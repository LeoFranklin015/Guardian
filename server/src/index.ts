import { loadConfig } from './config.js';
import { createApp } from './server.js';
import { createMemoryListingStore } from './marketplace/store.js';
import { getGuardianAccount } from './chain/smartAccounts.js';
import { ensureDeployed } from './chain/delegation.js';
import { handleWardMessage } from './agent/handle.js';
import { seedDemoCatalog, demoBounds } from './agent/demo.js';

const config = loadConfig();

// Catalog (seller dashboard) + guardian's bound + funded buyer account.
const store = seedDemoCatalog(createMemoryListingStore());
const buyer = await getGuardianAccount();
await ensureDeployed(buyer);

const baseUrl = `http://127.0.0.1:${config.port}`;

const app = createApp(config, {
  store,
  onMessage: (message) =>
    handleWardMessage(message, {
      store,
      bounds: demoBounds,
      buyer,
      baseUrl,
      twilio: { accountSid: config.twilio.accountSid, authToken: config.twilio.authToken },
    }),
});

app.listen(config.port, () => {
  console.log(`Guardian-ward agent live on :${config.port}`);
  console.log(`Inbound webhook: ${config.publicUrl}/twilio/inbound`);
  console.log(`x402 storefront:  ${baseUrl}/buy/<listingId>`);
  console.log(`Catalog: ${store.list().map((l) => `${l.name} ($${l.priceUsdc})`).join(' | ')}`);
  console.log(`Buyer (guardian): ${buyer.address}`);
  if (config.skipTwilioValidation) console.warn('⚠️  SKIP_TWILIO_VALIDATION is ON — dev only.');
});
