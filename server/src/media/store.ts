import { randomBytes } from 'node:crypto';

/**
 * Tiny in-memory media store. Twilio fetches outbound WhatsApp media from a public
 * URL, so a generated TTS clip is parked here and served at GET /media/:id via the
 * tunnel (PUBLIC_URL). Entries auto-expire — they only need to live long enough for
 * Twilio to fetch them once.
 */
interface MediaItem {
  buffer: Buffer;
  contentType: string;
  expiresAt: number;
}

const TTL_MS = 10 * 60_000;
const items = new Map<string, MediaItem>();

export function putMedia(buffer: Buffer, contentType: string): string {
  const id = randomBytes(12).toString('hex');
  items.set(id, { buffer, contentType, expiresAt: Date.now() + TTL_MS });
  return id;
}

export function getMedia(id: string): MediaItem | undefined {
  const it = items.get(id);
  if (!it) return undefined;
  if (Date.now() > it.expiresAt) {
    items.delete(id);
    return undefined;
  }
  return it;
}

// Sweep expired entries so the map can't grow unbounded.
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of items) if (now > v.expiresAt) items.delete(k);
}, 60_000).unref();
