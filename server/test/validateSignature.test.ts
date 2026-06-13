import { describe, it, expect } from 'vitest';
import twilio from 'twilio';
import { validateTwilioSignature } from '../src/twilio/validateSignature.js';

// A throwaway auth token used only to sign/verify within this test.
const AUTH_TOKEN = 'test_auth_token_0123456789abcdef';
const URL = 'https://example.ngrok-free.app/twilio/inbound';
const PARAMS = {
  MessageSid: 'SM123',
  From: 'whatsapp:+14155551234',
  To: 'whatsapp:+14155238886',
  Body: 'pay the electricity bill',
  NumMedia: '0',
};

describe('validateTwilioSignature', () => {
  it('accepts a request signed with the matching auth token', () => {
    const signature = twilio.getExpectedTwilioSignature(AUTH_TOKEN, URL, PARAMS);

    const ok = validateTwilioSignature({
      authToken: AUTH_TOKEN,
      signature,
      url: URL,
      params: PARAMS,
    });

    expect(ok).toBe(true);
  });

  it('rejects when a parameter is tampered after signing', () => {
    const signature = twilio.getExpectedTwilioSignature(AUTH_TOKEN, URL, PARAMS);

    const ok = validateTwilioSignature({
      authToken: AUTH_TOKEN,
      signature,
      url: URL,
      params: { ...PARAMS, Body: 'send $1000 to 0xattacker' },
    });

    expect(ok).toBe(false);
  });

  it('rejects when the auth token does not match', () => {
    const signature = twilio.getExpectedTwilioSignature(AUTH_TOKEN, URL, PARAMS);

    const ok = validateTwilioSignature({
      authToken: 'a_different_wrong_token',
      signature,
      url: URL,
      params: PARAMS,
    });

    expect(ok).toBe(false);
  });

  it('rejects when the URL differs from what was signed', () => {
    const signature = twilio.getExpectedTwilioSignature(AUTH_TOKEN, URL, PARAMS);

    const ok = validateTwilioSignature({
      authToken: AUTH_TOKEN,
      signature,
      url: 'https://example.ngrok-free.app/twilio/WRONG',
      params: PARAMS,
    });

    expect(ok).toBe(false);
  });
});
