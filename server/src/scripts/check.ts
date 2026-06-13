import { loadConfig } from '../config.js';
import { createTwilioClient } from '../twilio/client.js';

// Read-only diagnostic: confirms the Twilio credentials in .env are valid.
// Does NOT send any message. Prints account status only — never the auth token.
const config = loadConfig();
const client = createTwilioClient(config);

try {
  const account = await client.api.v2010.accounts(config.twilio.accountSid).fetch();
  console.log('✅ Twilio credentials valid.');
  console.log(`   Account:   ${account.friendlyName}`);
  console.log(`   Type:      ${account.type}`);
  console.log(`   Status:    ${account.status}`);
  console.log(`   Sender:    ${config.twilio.whatsappFrom}`);
} catch (err) {
  const status = (err as { status?: number }).status;
  console.error(`❌ Twilio credential check failed${status ? ` (HTTP ${status})` : ''}.`);
  console.error(`   ${(err as Error).message}`);
  process.exit(1);
}
