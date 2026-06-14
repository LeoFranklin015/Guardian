import type { MetaMaskSmartAccount } from '@metamask/smart-accounts-kit';
import type { InboundMessage } from '../twilio/types.js';
import type { ListingStore } from '../marketplace/types.js';
import type { PurchaseBounds } from '../bounds/types.js';
import type { StoredGrant } from '../buyer/storedGrantProvider.js';
import type { AgentEvent } from '../db/activity.js';
import { downloadMedia } from '../twilio/downloadMedia.js';
import { transcribeAudio } from '../venice/transcribe.js';
import { resolveIntent, type Intent } from '../venice/reason.js';
import { extractIntentFromImage } from '../venice/vision.js';
import { screenForScam } from './scamRubric.js';
import { purchase } from '../buyer/purchase.js';

export interface AgentDeps {
  store: ListingStore;
  bounds: PurchaseBounds;
  /** Preferred payer: the guardian's stored delegation. Or a key-holding buyer (e2e/legacy). */
  grant?: StoredGrant;
  buyer?: MetaMaskSmartAccount;
  /** Where the agent reaches the x402 seller (its own server). */
  baseUrl: string;
  twilio: { accountSid: string; authToken: string };
  /** USDC spent so far against the bound (budget ledger). '0' until a ledger exists. */
  spentUsdc?: () => string;
  /** Persist a structured event for the dashboard's Activity feed. */
  recordEvent?: (e: AgentEvent) => void;
}

/**
 * The ward's runtime loop:
 *   WhatsApp message (text / voice) → Venice ASR (voice) → Venice intent +
 *   deterministic scam screen → bound check → canonical x402 + 1Shot purchase →
 *   plain-language reply. Voice/NL degrade to a keyword path when Venice is unfunded.
 */
export async function handleWardMessage(message: InboundMessage, deps: AgentDeps): Promise<{ reply: string }> {
  // 0) Catalog up front — drives the intent mapping (NOT the ASR; ASR stays generic).
  const catalog = deps.store.list();

  // 1) Resolve the request text (transcribe a voice note via Venice ASR).
  let text = (message.body ?? '').trim();
  const audio = message.media.find((m) => m.contentType.startsWith('audio/'));
  const image = message.media.find((m) => m.contentType.startsWith('image/'));
  if (!text && audio) {
    try {
      const media = await downloadMedia(audio.url, deps.twilio);
      text = (await transcribeAudio(media.buffer, {
        contentType: audio.contentType,
        filename: 'voice.ogg',
        language: 'en',
        // Generic domain hint (NOT the catalog) — the intent model does the matching.
        prompt: 'A short spoken request to buy a product, refill a prescription, pay a bill, or send money to family.',
      })).trim();
      console.log('[asr] transcript:', JSON.stringify(text));
    } catch (err) {
      console.error('ASR failed', err);
      return { reply: "I couldn't understand that voice note. Please type what you'd like to buy." };
    }
  }

  // 2) Map to a catalog listing. A photo is the primary content → read it with Venice
  //    vision (any caption is passed only as a hint). Otherwise text → Venice reasoning.
  let intent: Intent;
  if (image) {
    try {
      const media = await downloadMedia(image.url, deps.twilio);
      intent = await extractIntentFromImage(media.buffer, image.contentType, catalog, text);
    } catch (err) {
      console.error('vision failed', err);
      return { reply: "I couldn't read that photo. Please type what you'd like, or send a voice note." };
    }
  } else if (text) {
    intent = await resolveIntent(text, catalog);
  } else {
    return { reply: "Hi! Tell me what you'd like to buy — a message, a voice note, or a photo of a bill." };
  }
  console.log('[intent]', JSON.stringify(intent), 'from', image ? `photo${text ? ` (caption="${text}")` : ''}` : `text=${JSON.stringify(text)}`);

  // A price / availability question — answer it, don't buy.
  if (intent.action === 'price' && intent.listingId) {
    const l = deps.store.get(intent.listingId);
    if (l) {
      return { reply: `${l.name} from ${l.sellerName} costs $${Number(l.priceUsdc).toFixed(2)}. Just tell me to buy it and I'll take care of it 🙂` };
    }
  }

  if (intent.action !== 'buy' || !intent.listingId) {
    const options = catalog.length
      ? ` Right now I can help you get: ${catalog.map((l) => l.name).join('; ')}.`
      : '';
    return { reply: `I'm not sure what you'd like me to get 🤔 You can send a message, a voice note, or a photo of a bill.${options}` };
  }
  const listing = deps.store.get(intent.listingId);
  if (!listing) return { reply: 'Sorry, that item is unavailable right now.' };

  // 3) Deterministic scam/anomaly screen (injection-resistant).
  const scam = screenForScam(text, listing, deps.bounds);
  if (scam.flagged) {
    console.warn('scam/anomaly flagged', { from: message.from, reasons: scam.reasons });
    deps.recordEvent?.({ kind: 'flagged', title: `Flagged: ${listing.name}`, detail: `"${text}"`, reason: scam.reasons.join('; '), listingId: listing.id, qty: intent.qty });
    return { reply: `⚠️ I can't do that — ${scam.reasons.join('; ')}. I've flagged it to your guardian for safety.` };
  }

  // 4) Bound check + canonical x402 + 1Shot purchase (paid via the guardian's grant).
  let result;
  try {
    result = await purchase({
      store: deps.store,
      baseUrl: deps.baseUrl,
      listingId: listing.id,
      qty: intent.qty,
      bounds: deps.bounds,
      ctx: { spentUsdc: deps.spentUsdc?.() ?? '0', now: Date.now() },
      grant: deps.grant,
      buyer: deps.buyer,
    });
  } catch (err) {
    console.error('purchase failed', err);
    const msg = (err as Error).message;
    const overCap = /exceeded|transfer-amount|allowance/i.test(msg);
    // Surface the on-chain bound on the guardian dashboard as a refusal (not a silent error).
    deps.recordEvent?.({
      kind: 'refused',
      title: `Refused: ${listing.name}`,
      detail: listing.sellerName,
      reason: overCap ? 'over the on-chain spending cap your guardian set' : 'payment could not be completed',
      listingId: listing.id,
      qty: intent.qty,
    });
    return {
      reply: overCap
        ? "Sorry, I can't — that would go over the spending limit your guardian set. I've let them know."
        : `Sorry, the payment didn't go through — ${msg}`,
    };
  }

  if (!result.ok) {
    deps.recordEvent?.({ kind: 'refused', title: `Refused: ${listing.name}`, detail: listing.sellerName, reason: result.reason, listingId: listing.id, qty: intent.qty });
    return { reply: `Sorry, I can't — ${result.reason}.` };
  }

  const txHash = result.paid?.settlement?.transaction;
  deps.recordEvent?.({
    kind: 'purchase',
    title: listing.name,
    detail: `${listing.sellerName}${result.paid?.deliverable ? ` · ${result.paid.deliverable}` : ''}`,
    amountUsdc: result.totalUsdc,
    txHash,
  });
  const code = result.paid?.deliverable ? ` Your code: ${result.paid.deliverable}.` : '';
  // Report what's left of the budget after this purchase.
  const cap = Number(deps.bounds.capUsdc) || 0;
  const spent = Number(deps.spentUsdc?.() ?? '0') || 0;
  const left = Math.max(0, cap - spent - (Number(result.totalUsdc) || 0));
  const budgetNote = cap > 0 ? ` 💰 You have $${left.toFixed(2)} of your $${cap.toFixed(2)} budget left.` : '';
  return { reply: `✅ Paid $${Number(result.totalUsdc).toFixed(2)} for ${listing.name} from ${listing.sellerName}.${code}${budgetNote}` };
}
