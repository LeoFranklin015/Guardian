import { getDb } from './mongo.js';

const last10 = (s: string) => s.replace(/\D/g, '').slice(-10);

export interface WardDoc {
  name?: string;
  whatsapp?: string;
  digits?: string; // last-10 of the number — the per-ward key
  setupAt?: string;
  joinedAt?: string;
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
    if (ward.joinedAt) return { newlyJoined: false, ward };
    const joinedAt = new Date().toISOString();
    await db.collection('ward').updateOne({ digits }, { $set: { joinedAt } });
    return { newlyJoined: true, ward: { ...ward, joinedAt } };
  } catch {
    return { newlyJoined: false, ward: null };
  }
}
