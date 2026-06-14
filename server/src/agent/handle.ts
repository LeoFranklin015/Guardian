import type { MetaMaskSmartAccount } from '@metamask/smart-accounts-kit';
import type { InboundMessage } from '../twilio/types.js';
import type { ListingStore } from '../marketplace/types.js';
import type { PurchaseBounds } from '../bounds/types.js';
import { downloadMedia } from '../twilio/downloadMedia.js';
import { transcribeAudio } from '../venice/transcribe.js';
import { resolveIntent } from '../venice/reason.js';
import { screenForScam } from './scamRubric.js';
import { purchase } from '../buyer/purchase.js';

export interface AgentDeps {
  store: ListingStore;
  bounds: PurchaseBounds;
  buyer: MetaMaskSmartAccount;
  /** Where the agent reaches the x402 seller (its own server). */
  baseUrl: string;
  twilio: { accountSid: string; authToken: string };
  /** USDC spent so far against the bound (budget ledger). '0' until a ledger exists. */
  spentUsdc?: () => string;
}

/**
 * The ward's runtime loop:
 *   WhatsApp message (text / voice) → Venice ASR (voice) → Venice intent +
 *   deterministic scam screen → bound check → canonical x402 + 1Shot purchase →
 *   plain-language reply. Voice/NL degrade to a keyword path when Venice is unfunded.
 */
export async function handleWardMessage(message: InboundMessage, deps: AgentDeps): Promise<{ reply: string }> {
  // 1) Resolve the request text (transcribe a voice note via Venice ASR).
  let text = (message.body ?? '').trim();
  const audio = message.media.find((m) => m.contentType.startsWith('audio/'));
  if (!text && audio) {
    try {
      const media = await downloadMedia(audio.url, deps.twilio);
      text = (await transcribeAudio(media.buffer, { contentType: audio.contentType, filename: 'voice.ogg' })).trim();
    } catch (err) {
      console.error('ASR failed', err);
      return { reply: "I couldn't understand that voice note (my hearing isn't set up yet). Please type what you'd like to buy." };
    }
  }
  if (!text) return { reply: "Hi! Tell me what you'd like to buy — text or a voice note." };

  // 2) Map to a catalog listing (Venice, with a keyword fallback).
  const catalog = deps.store.list();
  const intent = await resolveIntent(text, catalog);
  if (intent.action !== 'buy' || !intent.listingId) {
    return { reply: `I couldn't match that to anything I can buy. You can ask for: ${catalog.map((l) => l.name).join('; ')}.` };
  }
  const listing = deps.store.get(intent.listingId);
  if (!listing) return { reply: 'Sorry, that item is unavailable right now.' };

  // 3) Deterministic scam/anomaly screen (injection-resistant).
  const scam = screenForScam(text, listing, deps.bounds);
  if (scam.flagged) {
    console.warn('scam/anomaly flagged', { from: message.from, reasons: scam.reasons });
    return { reply: `⚠️ I can't do that — ${scam.reasons.join('; ')}. I've flagged it to your guardian for safety.` };
  }

  // 4) Bound check + canonical x402 + 1Shot purchase.
  const result = await purchase({
    store: deps.store,
    baseUrl: deps.baseUrl,
    listingId: listing.id,
    qty: intent.qty,
    bounds: deps.bounds,
    ctx: { spentUsdc: deps.spentUsdc?.() ?? '0', now: Date.now() },
    buyer: deps.buyer,
  });
  if (!result.ok) return { reply: `Sorry, I can't — ${result.reason}.` };

  const code = result.paid?.deliverable ? ` Your code: ${result.paid.deliverable}.` : '';
  return { reply: `✅ Paid ${result.totalUsdc} USDC for ${listing.name} from ${listing.sellerName}.${code}` };
}
