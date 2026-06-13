import { loadConfig } from '../config.js';
import { createTwilioClient, sendWhatsAppMessage } from '../twilio/client.js';

// Usage: npm run send -- <to-e164> [message words...]
//   npm run send -- +14155551234 "Setup complete — you can text me now."
const to = process.argv[2];
const body = process.argv.slice(3).join(' ') || 'Hello from the Guardian–Ward agent 👋';

if (!to) {
  console.error('Usage: npm run send -- <to-e164> [message...]');
  console.error('Example: npm run send -- +14155551234 "Setup complete"');
  process.exit(1);
}

const config = loadConfig();
const client = createTwilioClient(config);

const sid = await sendWhatsAppMessage(client, { to, from: config.twilio.whatsappFrom, body });
console.log(`Sent message ${sid} to ${to}`);
