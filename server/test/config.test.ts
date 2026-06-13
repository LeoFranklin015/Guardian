import { describe, it, expect } from 'vitest';
import { loadConfig } from '../src/config.js';

const base = {
  TWILIO_ACCOUNT_SID: 'AC123',
  TWILIO_AUTH_TOKEN: 'tok',
  TWILIO_WHATSAPP_FROM: 'whatsapp:+14155238886',
  PUBLIC_URL: 'https://x.ngrok-free.app',
};

describe('loadConfig', () => {
  it('returns typed config with sensible defaults', () => {
    const c = loadConfig(base);
    expect(c.port).toBe(3000);
    expect(c.publicUrl).toBe('https://x.ngrok-free.app');
    expect(c.twilio.accountSid).toBe('AC123');
    expect(c.twilio.authToken).toBe('tok');
    expect(c.twilio.whatsappFrom).toBe('whatsapp:+14155238886');
    expect(c.skipTwilioValidation).toBe(false);
  });

  it('parses PORT and SKIP_TWILIO_VALIDATION', () => {
    const c = loadConfig({ ...base, PORT: '8080', SKIP_TWILIO_VALIDATION: 'true' });
    expect(c.port).toBe(8080);
    expect(c.skipTwilioValidation).toBe(true);
  });

  it('throws listing every missing required var', () => {
    let message = '';
    try {
      loadConfig({});
    } catch (e) {
      message = (e as Error).message;
    }
    expect(message).toContain('TWILIO_ACCOUNT_SID');
    expect(message).toContain('TWILIO_AUTH_TOKEN');
    expect(message).toContain('TWILIO_WHATSAPP_FROM');
    expect(message).toContain('PUBLIC_URL');
  });

  it('strips a trailing slash from PUBLIC_URL', () => {
    const c = loadConfig({ ...base, PUBLIC_URL: 'https://x.ngrok-free.app/' });
    expect(c.publicUrl).toBe('https://x.ngrok-free.app');
  });
});
