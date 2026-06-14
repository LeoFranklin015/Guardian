import { loadConfig } from './config.js';
import { createApp } from './server.js';
import { createMemoryListingStore } from './marketplace/store.js';
import { createTwilioClient, sendWhatsAppMessage } from './twilio/client.js';
import { handleWardMessage } from './agent/handle.js';
import { markWardJoined } from './db/ward.js';
import { wardIntroMessage } from './api/onboard.js';
import { loadCatalogFromMongo, loadActiveGrant } from './db/catalog.js';
import { recordActivity } from './db/activity.js';

const config = loadConfig();
const twilioClient = createTwilioClient(config);
const sendReply = (to: string, body: string) =>
  sendWhatsAppMessage(twilioClient, { to, from: config.twilio.whatsappFrom, body }).catch((e) => console.error('outbound send failed', (e as Error).message));

// Catalog comes from the dashboard's Mongo (merchants + products). No dummy data.
const store = createMemoryListingStore();
try {
  const items = await loadCatalogFromMongo();
  items.forEach((i) => store.create(i));
  console.log(`Catalog from Mongo: ${items.length} product(s)${items.length ? ` — ${items.map((i) => i.name).join(' | ')}` : ' (empty — add some in the Seller Studio)'}`);
} catch (err) {
  console.warn('Could not load catalog from Mongo:', (err as Error).message);
}

const baseUrl = `http://127.0.0.1:${config.port}`;

const app = createApp(config, {
  store,
  onMessage: async (message) => {
    // Reflect the ward's WhatsApp join on the dashboard (best-effort, shared Mongo).
    const { newlyJoined, ward } = await markWardJoined(message.from);
    if (newlyJoined) console.log(`Ward joined WhatsApp: ${message.from}`);

    // Sandbox "join <code>" handshake — greet rather than treating it as a purchase.
    if (/^join\b/i.test((message.body ?? '').trim())) {
      return { reply: wardIntroMessage(ward?.name ?? '') };
    }

    // Per-ward: the grant for THIS ward's number supplies the bound + on-chain payer.
    const active = await loadActiveGrant(message.from).catch(() => null);
    if (!active) {
      return { reply: "I'm not set up yet — please ask your family to finish setup (connect a wallet and grant a budget) in the Aegis dashboard." };
    }

    // 1Shot settlement can exceed Twilio's ~15s webhook timeout, so we ACK now and
    // send the real result (✅ paid / refused / flagged) as a separate outbound
    // message once the purchase completes.
    void (async () => {
      try {
        const { reply } = await handleWardMessage(message, {
          store,
          bounds: active.bounds,
          grant: active.payer,
          baseUrl,
          twilio: { accountSid: config.twilio.accountSid, authToken: config.twilio.authToken },
          recordEvent: (e) => { void recordActivity({ ...e, guardian: active.guardian, ward: message.from }); },
        });
        await sendReply(message.from, reply);
      } catch (err) {
        console.error('async handling failed', err);
        await sendReply(message.from, "Sorry — something went wrong handling that. Please try again.");
      }
    })();

    return { reply: "🛒 Got it — processing your request. I'll confirm here in a moment…" };
  },
});

app.listen(config.port, () => {
  console.log(`Guardian-ward agent live on :${config.port}`);
  console.log(`Inbound webhook: ${config.publicUrl}/twilio/inbound`);
  console.log(`x402 storefront: ${baseUrl}/buy/<listingId>`);
  if (config.skipTwilioValidation) console.warn('⚠️  SKIP_TWILIO_VALIDATION is ON — dev only.');
});
