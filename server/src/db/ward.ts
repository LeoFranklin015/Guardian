import { getDb } from './mongo.js';

const last10 = (s: string) => s.replace(/\D/g, '').slice(-10);

export interface WardDoc {
  name?: string;
  whatsapp?: string;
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
    const ward = (await db.collection('ward').findOne({}, { projection: { _id: 0 } })) as WardDoc | null;
    if (!ward?.whatsapp) return { newlyJoined: false, ward: null };
    if (last10(String(ward.whatsapp)) !== last10(fromNumber)) return { newlyJoined: false, ward };
    if (ward.joinedAt) return { newlyJoined: false, ward };
    const joinedAt = new Date().toISOString();
    await db.collection('ward').updateOne({}, { $set: { joinedAt } });
    return { newlyJoined: true, ward: { ...ward, joinedAt } };
  } catch {
    return { newlyJoined: false, ward: null };
  }
}
