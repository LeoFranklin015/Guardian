import { describe, it, expect, afterEach } from 'vitest';
import type { Server } from 'node:http';
import twilio from 'twilio';
import { createApp } from '../src/server.js';
import type { AppConfig } from '../src/config.js';

const AUTH_TOKEN = 'test_auth_token_for_server';

function makeConfig(): AppConfig {
  return {
    port: 0,
    publicUrl: 'http://127.0.0.1:0', // overwritten once the real port is known
    twilio: { accountSid: 'AC_test', authToken: AUTH_TOKEN, whatsappFrom: 'whatsapp:+14155238886' },
    skipTwilioValidation: false,
  };
}

const servers: Server[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((s) => new Promise<void>((r) => s.close(() => r()))));
});

/** Start the app on an ephemeral port and point publicUrl at it (so signatures line up). */
async function start(config: AppConfig): Promise<{ port: number; base: string }> {
  const app = createApp(config, { onMessage: async (m) => ({ reply: `got:${m.body}` }) });
  const server = app.listen(0);
  servers.push(server);
  await new Promise<void>((r) => server.once('listening', () => r()));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  config.publicUrl = `http://127.0.0.1:${port}`; // handler reads this at request time
  return { port, base: `http://127.0.0.1:${port}` };
}

describe('inbound webhook server', () => {
  it('GET /health returns ok', async () => {
    const config = makeConfig();
    const { base } = await start(config);
    const res = await fetch(`${base}/health`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: 'ok' });
  });

  it('routes a correctly-signed text message to the handler and replies as TwiML', async () => {
    const config = makeConfig();
    const { base } = await start(config);

    const params: Record<string, string> = {
      MessageSid: 'SM123',
      From: 'whatsapp:+14155551234',
      To: 'whatsapp:+14155238886',
      Body: 'pay the electricity bill',
      NumMedia: '0',
      ProfileName: 'Grandma Jo',
    };
    const url = `${base}/twilio/inbound`;
    const signature = twilio.getExpectedTwilioSignature(AUTH_TOKEN, url, params);

    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        'x-twilio-signature': signature,
      },
      body: new URLSearchParams(params).toString(),
    });

    expect(res.status).toBe(200);
    const xml = await res.text();
    expect(xml).toContain('<Response>');
    expect(xml).toContain('<Message>');
    expect(xml).toContain('got:pay the electricity bill');
  });

  it('rejects a request with a bad signature (403)', async () => {
    const config = makeConfig();
    const { base } = await start(config);

    const params: Record<string, string> = {
      MessageSid: 'SM999',
      From: 'whatsapp:+14155551234',
      To: 'whatsapp:+14155238886',
      Body: 'hi',
      NumMedia: '0',
    };

    const res = await fetch(`${base}/twilio/inbound`, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        'x-twilio-signature': 'totally-wrong-signature',
      },
      body: new URLSearchParams(params).toString(),
    });

    expect(res.status).toBe(403);
  });
});
