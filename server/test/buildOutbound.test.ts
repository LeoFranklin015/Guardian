import { describe, it, expect } from 'vitest';
import { buildOutboundMessage } from '../src/twilio/buildOutbound.js';

describe('buildOutboundMessage', () => {
  it('prefixes to/from with whatsapp: and includes the body', () => {
    const params = buildOutboundMessage({
      to: '+14155551234',
      from: '+14155238886',
      body: 'Paid $8.40 for electricity. You have $41.60 left this month.',
    });

    expect(params).toEqual({
      to: 'whatsapp:+14155551234',
      from: 'whatsapp:+14155238886',
      body: 'Paid $8.40 for electricity. You have $41.60 left this month.',
    });
  });

  it('does not double-prefix already-prefixed addresses', () => {
    const params = buildOutboundMessage({
      to: 'whatsapp:+14155551234',
      from: 'whatsapp:+14155238886',
      body: 'hi',
    });

    expect(params.to).toBe('whatsapp:+14155551234');
    expect(params.from).toBe('whatsapp:+14155238886');
  });

  it('wraps a single mediaUrl string into an array', () => {
    const params = buildOutboundMessage({
      to: '+14155551234',
      from: '+14155238886',
      mediaUrl: 'https://example.test/reply.ogg',
    });

    expect(params.mediaUrl).toEqual(['https://example.test/reply.ogg']);
  });

  it('preserves an array of mediaUrls and an accompanying body', () => {
    const params = buildOutboundMessage({
      to: '+14155551234',
      from: '+14155238886',
      body: 'here you go',
      mediaUrl: ['https://example.test/a.png', 'https://example.test/b.png'],
    });

    expect(params.body).toBe('here you go');
    expect(params.mediaUrl).toEqual(['https://example.test/a.png', 'https://example.test/b.png']);
  });

  it('throws when neither body nor media is provided', () => {
    expect(() =>
      buildOutboundMessage({ to: '+14155551234', from: '+14155238886' }),
    ).toThrow(/body or media/i);
  });
});
