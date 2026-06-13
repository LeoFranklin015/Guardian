import { describe, it, expect, afterEach } from 'vitest';
import http from 'node:http';
import { downloadMedia } from '../src/twilio/downloadMedia.js';

const ACCOUNT_SID = 'AC_test_sid';
const AUTH_TOKEN = 'test_token';
const expectedAuth = 'Basic ' + Buffer.from(`${ACCOUNT_SID}:${AUTH_TOKEN}`).toString('base64');

function listen(server: http.Server): Promise<number> {
  return new Promise((resolve) =>
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve(typeof addr === 'object' && addr ? addr.port : 0);
    }),
  );
}

const servers: http.Server[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((s) => new Promise<void>((r) => s.close(() => r()))));
});

describe('downloadMedia', () => {
  it('downloads bytes and content-type when Basic auth is correct', async () => {
    const payload = Buffer.from([0xff, 0xd8, 0xff, 0xe0]); // JPEG magic bytes
    const server = http.createServer((req, res) => {
      if (req.headers.authorization !== expectedAuth) {
        res.writeHead(401);
        res.end('unauthorized');
        return;
      }
      res.writeHead(200, { 'content-type': 'image/jpeg' });
      res.end(payload);
    });
    servers.push(server);
    const port = await listen(server);

    const media = await downloadMedia(`http://127.0.0.1:${port}/media`, {
      accountSid: ACCOUNT_SID,
      authToken: AUTH_TOKEN,
    });

    expect(media.contentType).toBe('image/jpeg');
    expect(media.bytes).toBe(4);
    expect(Buffer.compare(media.buffer, payload)).toBe(0);
  });

  it('throws when credentials are rejected', async () => {
    const server = http.createServer((req, res) => {
      if (req.headers.authorization !== expectedAuth) {
        res.writeHead(401);
        res.end('unauthorized');
        return;
      }
      res.writeHead(200);
      res.end('ok');
    });
    servers.push(server);
    const port = await listen(server);

    await expect(
      downloadMedia(`http://127.0.0.1:${port}/media`, { accountSid: 'wrong', authToken: 'wrong' }),
    ).rejects.toThrow(/401/);
  });

  it('follows a redirect to the media CDN url (mirrors Twilio api -> cdn)', async () => {
    const payload = Buffer.from('hello-audio-bytes');

    const cdn = http.createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'audio/ogg' });
      res.end(payload);
    });
    servers.push(cdn);
    const cdnPort = await listen(cdn);

    const api = http.createServer((req, res) => {
      if (req.headers.authorization !== expectedAuth) {
        res.writeHead(401);
        res.end('no');
        return;
      }
      res.writeHead(302, { location: `http://127.0.0.1:${cdnPort}/file` });
      res.end();
    });
    servers.push(api);
    const apiPort = await listen(api);

    const media = await downloadMedia(`http://127.0.0.1:${apiPort}/media`, {
      accountSid: ACCOUNT_SID,
      authToken: AUTH_TOKEN,
    });

    expect(media.contentType).toBe('audio/ogg');
    expect(media.buffer.toString()).toBe('hello-audio-bytes');
  });
});
