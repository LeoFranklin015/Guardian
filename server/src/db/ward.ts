import { getDb } from './mongo.js';

const last10 = (s: string) => s.replace(/\D/g, '').slice(-10);

export interface WardDoc {
  name?: string;
  whatsapp?: string;
  digits?: string; // last-10 of the number — the per-ward key
  setupAt?: string;
  joinedAt?: string; // first time they ever joined
  lastSeenAt?: string; // most recent inbound — the 24h window is measured from here
}

/**
 * Mark the configured ward as "joined" when an inbound WhatsApp message arrives
 * from their number (Twilio doesn't notify us on sandbox join, but their first
 * message proves they're connected). Best-effort + idempotent. Returns the ward
 * and whether this was the first time they connected.
 */
export async function markWardJoined(fromNumber: string): Promise<{ newlyJoined: boolean; ward: WardDoc | null }> {
  try {
    const db = await getDb();
    const digits = last10(fromNumber);
    // Wards are keyed by their number — look up THIS ward, not a global one.
    const ward = (await db.collection('ward').findOne({ digits }, { projection: { _id: 0 } })) as WardDoc | null;
    if (!ward) return { newlyJoined: false, ward: null };
    const now = new Date().toISOString();
    // Was the 24h window closed (or never opened) right before this message?
    const DAY = 24 * 60 * 60 * 1000;
    const wasConnected = !!ward.lastSeenAt && Date.now() - Date.parse(ward.lastSeenAt) < DAY;
    const newlyJoined = !wasConnected; // first join OR re-join after the window expired
    const set: Record<string, string> = { lastSeenAt: now }; // every inbound reopens the window
    if (!ward.joinedAt) set.joinedAt = now;
    await db.collection('ward').updateOne({ digits }, { $set: set });
    return { newlyJoined, ward: { ...ward, ...set } };
  } catch {
    return { newlyJoined: false, ward: null };
  }
}
