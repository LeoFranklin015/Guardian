import { describe, it, expect } from 'vitest';
import { parseInboundMessage } from '../src/twilio/parseInbound.js';

// Representative Twilio WhatsApp inbound payloads (application/x-www-form-urlencoded,
// already parsed into a plain object — values are always strings from Twilio).

describe('parseInboundMessage', () => {
  it('parses a plain text message and strips the whatsapp: prefix', () => {
    const msg = parseInboundMessage({
      MessageSid: 'SM123',
      From: 'whatsapp:+14155551234',
      To: 'whatsapp:+14155238886',
      Body: 'pay the electricity bill',
      NumMedia: '0',
      ProfileName: 'Grandma Jo',
      WaId: '14155551234',
    });

    expect(msg.messageSid).toBe('SM123');
    expect(msg.from).toBe('+14155551234');
    expect(msg.channelFrom).toBe('whatsapp:+14155551234');
    expect(msg.to).toBe('+14155238886');
    expect(msg.body).toBe('pay the electricity bill');
    expect(msg.profileName).toBe('Grandma Jo');
    expect(msg.waId).toBe('14155551234');
    expect(msg.hasMedia).toBe(false);
    expect(msg.media).toEqual([]);
  });

  it('parses a single image media item', () => {
    const msg = parseInboundMessage({
      MessageSid: 'SM456',
      From: 'whatsapp:+14155551234',
      To: 'whatsapp:+14155238886',
      Body: '',
      NumMedia: '1',
      MediaUrl0: 'https://api.twilio.com/2010-04-01/Accounts/AC1/Messages/SM456/Media/ME1',
      MediaContentType0: 'image/jpeg',
    });

    expect(msg.hasMedia).toBe(true);
    expect(msg.media).toEqual([
      {
        url: 'https://api.twilio.com/2010-04-01/Accounts/AC1/Messages/SM456/Media/ME1',
        contentType: 'image/jpeg',
      },
    ]);
  });

  it('parses a voice note (audio media)', () => {
    const msg = parseInboundMessage({
      MessageSid: 'SM789',
      From: 'whatsapp:+14155551234',
      To: 'whatsapp:+14155238886',
      NumMedia: '1',
      MediaUrl0: 'https://api.twilio.com/2010-04-01/Accounts/AC1/Messages/SM789/Media/ME2',
      MediaContentType0: 'audio/ogg',
    });

    expect(msg.body).toBe(''); // missing Body defaults to empty string
    expect(msg.media).toEqual([
      {
        url: 'https://api.twilio.com/2010-04-01/Accounts/AC1/Messages/SM789/Media/ME2',
        contentType: 'audio/ogg',
      },
    ]);
  });

  it('parses multiple media items in order', () => {
    const msg = parseInboundMessage({
      MessageSid: 'SM999',
      From: 'whatsapp:+14155551234',
      To: 'whatsapp:+14155238886',
      NumMedia: '2',
      MediaUrl0: 'https://example.test/a',
      MediaContentType0: 'image/png',
      MediaUrl1: 'https://example.test/b',
      MediaContentType1: 'application/pdf',
    });

    expect(msg.media).toEqual([
      { url: 'https://example.test/a', contentType: 'image/png' },
      { url: 'https://example.test/b', contentType: 'application/pdf' },
    ]);
  });

  it('defaults optional fields when absent', () => {
    const msg = parseInboundMessage({
      MessageSid: 'SM000',
      From: 'whatsapp:+14155551234',
      To: 'whatsapp:+14155238886',
    });

    expect(msg.body).toBe('');
    expect(msg.profileName).toBe('');
    expect(msg.waId).toBe('');
    expect(msg.hasMedia).toBe(false);
    expect(msg.media).toEqual([]);
  });
});
