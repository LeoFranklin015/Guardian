import twilio from 'twilio';
import { getDb } from '../db/mongo.js';

interface WardDoc { name?: string; whatsapp?: string; digits?: string; guardian?: string; joinedAt?: string; setupAt?: string }

/**
 * Detect a sandbox join the webhook can't see. Twilio consumes the literal
 * "join <code>" message for registration and never POSTs it to our inbound
 * webhook — BUT it still logs it in the Messages API. So we poll: any inbound
 * message from the ward proves they've connected. Short-circuits once joined.
 */
const last10 = (s: string) => (s ?? '').replace(/\D/g, '').slice(-10);

export async function checkWardJoinedViaTwilio(whatsapp?: string, guardian?: string): Promise<WardDoc | null> {
  const db = await getDb();
  const filter: Record<string, string> = {};
  if (whatsapp) filter.digits = last10(whatsapp);
  if (guardian) filter.guardian = guardian.toLowerCase();
  const ward = (whatsapp
    ? await db.collection('ward').findOne(filter, { projection: { _id: 0 } })
    : (await db.collection('ward').find(filter, { projection: { _id: 0 } }).sort({ setupAt: -1 }).limit(1).toArray())[0]) as WardDoc | null;
  if (!ward?.whatsapp) return null;
  if (ward.joinedAt) return ward; // already known — don't hit Twilio again

  const accountSid = process.env.TWILIO_ACCOUNT_SID;
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  if (!accountSid || !authToken) return ward;

  try {
    const client = twilio(accountSid, authToken);
    const from = `whatsapp:+${ward.whatsapp.replace(/\D/g, '')}`;
    // Only messages sent AFTER setup count — a stale prior "join" must not auto-connect.
    const msgs = await client.messages.list(
      ward.setupAt ? { from, limit: 5, dateSentAfter: new Date(ward.setupAt) } : { from, limit: 5 },
    );
    if (msgs.length > 0) {
      const joinedAt = new Date().toISOString();
      await db.collection('ward').updateOne({ digits: ward.digits }, { $set: { joinedAt } });
      return { ...ward, joinedAt };
    }
  } catch {
    /* best-effort — Twilio hiccup shouldn't break the dashboard poll */
  }
  return ward;
}
