import { loadConfig } from './config.js';
import { createApp } from './server.js';

const config = loadConfig();
const app = createApp(config);

app.listen(config.port, () => {
  console.log(`Server listening on :${config.port}`);
  console.log(`Inbound webhook: ${config.publicUrl}/twilio/inbound`);
  console.log(`Health check:    ${config.publicUrl}/health`);
  if (config.skipTwilioValidation) {
    console.warn('⚠️  SKIP_TWILIO_VALIDATION is ON — inbound signatures are NOT verified. Dev only.');
  }
});
