import { loadConfig } from './config.js';
import { createApp } from './server.js';
import { createMemoryListingStore } from './marketplace/store.js';
import { handleWardMessage } from './agent/handle.js';
import { markWardJoined } from './db/ward.js';
import { wardIntroMessage } from './api/onboard.js';
import { loadCatalogFromMongo, loadActiveGrant } from './db/catalog.js';
import { recordActivity } from './db/activity.js';

const config = loadConfig();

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

    // The guardian's grant supplies BOTH the bound and the on-chain payer.
    const active = await loadActiveGrant().catch(() => null);
    if (!active) {
      return { reply: "I'm not set up yet — please ask your family to finish setup (connect a wallet and grant a budget) in the Aegis dashboard." };
    }

    return handleWardMessage(message, {
      store,
      bounds: active.bounds,
      grant: active.payer,
      baseUrl,
      twilio: { accountSid: config.twilio.accountSid, authToken: config.twilio.authToken },
      recordEvent: (e) => { void recordActivity(e); },
    });
  },
});

app.listen(config.port, () => {
  console.log(`Guardian-ward agent live on :${config.port}`);
  console.log(`Inbound webhook: ${config.publicUrl}/twilio/inbound`);
  console.log(`x402 storefront: ${baseUrl}/buy/<listingId>`);
  if (config.skipTwilioValidation) console.warn('⚠️  SKIP_TWILIO_VALIDATION is ON — dev only.');
});
