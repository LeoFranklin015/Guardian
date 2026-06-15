import { loadConfig } from './config.js';
import { createApp } from './server.js';
import { createMemoryListingStore } from './marketplace/store.js';
import { createTwilioClient, sendWhatsAppMessage } from './twilio/client.js';
import { handleWardMessage } from './agent/handle.js';
import { enqueue } from './agent/queue.js';
import { loadSpentUsdc, loadWardBudget, budgetReply } from './agent/budget.js';
import { synthesizeSpeech } from './venice/tts.js';
import { putMedia } from './media/store.js';
import { markWardJoined } from './db/ward.js';
import { wardIntroMessage } from './api/onboard.js';
import { loadActiveGrant, refreshCatalogInto } from './db/catalog.js';
import { recordActivity } from './db/activity.js';

const config = loadConfig();
const twilioClient = createTwilioClient(config);
const sendReply = (to: string, body: string) =>
  sendWhatsAppMessage(twilioClient, { to, from: config.twilio.whatsappFrom, body }).catch((e) => console.error('outbound send failed', (e as Error).message));

// Voice-in → voice-out: speak the reply with Venice TTS and send it as a WhatsApp
// voice note (Twilio fetches the mp3 from our /media route via the tunnel). Falls
// back to text if TTS, hosting, or PUBLIC_URL is unavailable — never blocks the reply.
const sendVoiceReply = async (to: string, body: string) => {
  try {
    if (!config.publicUrl) throw new Error('no PUBLIC_URL for media hosting');
    // Strip emojis from the spoken text (TTS mispronounces them); keep them in the caption.
    const spoken = body.replace(/[\p{Extended_Pictographic}️]/gu, '').replace(/\s{2,}/g, ' ').trim();
    const mp3 = await synthesizeSpeech(spoken, { voice: 'CalmWoman' });
    const id = putMedia(mp3, 'audio/mpeg');
    const url = `${config.publicUrl}/media/${id}`;
    await sendWhatsAppMessage(twilioClient, { to, from: config.twilio.whatsappFrom, body, mediaUrl: [url] });
  } catch (e) {
    console.error('voice reply failed — falling back to text:', (e as Error).message);
    await sendReply(to, body);
  }
};

// Catalog comes from the dashboard's Mongo (merchants + products). No dummy data.
const store = createMemoryListingStore();
try {
  await refreshCatalogInto(store, { force: true });
  const items = store.list();
  console.log(`Catalog from Mongo: ${items.length} product(s)${items.length ? ` — ${items.map((i) => i.name).join(' | ')}` : ' (empty — add some in the Seller Studio)'}`);
} catch (err) {
  console.warn('Could not load catalog from Mongo:', (err as Error).message);
}

const baseUrl = `http://127.0.0.1:${config.port}`;

// A pure greeting / "what is this?" / help message — explain what Guardian is,
// rather than trying to match it to a product. Only consulted for text-only
// messages (a photo or voice note is always an actionable request).
function isGreetingOrHelp(body: string): boolean {
  const b = body.toLowerCase().trim().replace(/[!.?,]+$/g, '').trim();
  if (!b) return true;
  if (/^(hi+|hey+|hello+|helo|yo|hola|namaste|sup|start|menu)$/.test(b)) return true;
  if (/^good\s+(morning|afternoon|evening|day)$/.test(b)) return true;
  if (/what(?:['’]s| is)? this|who are you|what (?:can|do) you do|how (?:does|do) (?:this|you) work|what are you|^help\b|help me/.test(b)) return true;
  return false;
}

// "How much do I have left?" / "what's my budget?" — fetch + report, don't buy.
function isBalanceQuery(body: string): boolean {
  const b = body.toLowerCase();
  if (/\b(budget|balance)\b/.test(b)) return true;
  if (/how much.*\b(left|spent|remaining|do i have|have i)\b/.test(b)) return true;
  if (/(money|budget|spending) (left|remaining)/.test(b)) return true;
  if (/what(?:['’]s| is) (?:my )?(?:left|remaining|limit)/.test(b)) return true;
  return false;
}

const app = createApp(config, {
  store,
  onMessage: async (message) => {
    // Reflect the ward's WhatsApp join on the dashboard (best-effort, shared Mongo).
    const { newlyJoined, ward } = await markWardJoined(message.from);
    if (newlyJoined) console.log(`Ward joined WhatsApp: ${message.from}`);

    const body = (message.body ?? '').trim();
    const textOnly = message.media.length === 0;

    // Fast paths (no on-chain work) — reply inline via TwiML, instantly:
    //  • the sandbox "join <code>" handshake, or
    //  • a greeting / "what is this?" → explain what Guardian is.
    if (textOnly && (/^join\b/i.test(body) || isGreetingOrHelp(body))) {
      return { reply: wardIntroMessage(ward?.name ?? '') };
    }

    // Per-ward: the grant for THIS ward's number supplies the bound + on-chain payer.
    const active = await loadActiveGrant(message.from).catch(() => null);
    if (!active) {
      return { reply: "I'm not set up yet — please ask your family to finish setup (connect a wallet and grant a budget) in the Guardian dashboard." };
    }

    // Budget / "how much do I have left?" — fetch the live cap, spend, and on-chain
    // wallet balance, and report inline (fast, no purchase).
    if (textOnly && isBalanceQuery(body)) {
      const summary = await loadWardBudget({
        capUsdc: active.bounds.capUsdc,
        ward: message.from,
        guardian: active.guardian,
        sinceMs: active.grantedAt,
        smartAccount: active.payer.guardianSmartAccount,
      });
      return { reply: budgetReply(summary) };
    }

    // Actionable request. A purchase (intent → x402 → 1Shot settlement) can exceed
    // Twilio's ~15s webhook window, so we answer the webhook with an empty response
    // NOW (no "processing…" placeholder) and run the work on a per-ward queue,
    // sending the real result (✅ paid / refused / flagged) via the outbound API.
    enqueue(message.from, async () => {
      try {
        // Live-reload the catalog so dashboard-added merchants/products are matchable without a restart.
        await refreshCatalogInto(store);
        // Real spend against the current grant → the bound check enforces the cap
        // off-chain (clean refusal before gas) and the confirmation shows what's left.
        const spent = await loadSpentUsdc(message.from, active.guardian, active.grantedAt);
        const { reply } = await handleWardMessage(message, {
          store,
          bounds: active.bounds,
          grant: active.payer,
          baseUrl,
          twilio: { accountSid: config.twilio.accountSid, authToken: config.twilio.authToken },
          spentUsdc: () => String(spent),
          recordEvent: (e) => { void recordActivity({ ...e, guardian: active.guardian, ward: message.from }); },
        });
        // If the ward sent a voice note, reply by voice (Venice TTS); otherwise text.
        const wasVoice = message.media.some((m) => m.contentType.startsWith('audio/'));
        if (wasVoice) await sendVoiceReply(message.from, reply);
        else await sendReply(message.from, reply);
      } catch (err) {
        console.error('queued handling failed', err);
        await sendReply(message.from, "Sorry — something went wrong handling that. Please try again.");
      }
    });

    return {}; // empty TwiML — the result follows via the outbound API
  },
});

app.listen(config.port, () => {
  console.log(`Guardian-ward agent live on :${config.port}`);
  console.log(`Inbound webhook: ${config.publicUrl}/twilio/inbound`);
  console.log(`x402 storefront: ${baseUrl}/buy/<listingId>`);
  if (config.skipTwilioValidation) console.warn('⚠️  SKIP_TWILIO_VALIDATION is ON — dev only.');
});
