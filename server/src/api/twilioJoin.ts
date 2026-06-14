import twilio from 'twilio';
import { getDb } from '../db/mongo.js';

interface WardDoc { name?: string; whatsapp?: string; digits?: string; guardian?: string; joinedAt?: string; lastSeenAt?: string; setupAt?: string }

const DAY = 24 * 60 * 60 * 1000; // Twilio sandbox service window: 24h since the ward's last message

/**
 * Detect a sandbox join the webhook can't see. Twilio consumes the literal
 * "join <code>" message for registration and never POSTs it to our inbound
 * webhook — BUT it still logs it in the Messages API. So we poll: any inbound
 * message from the ward (within the last 24h) keeps them connected.
 *
 * The 24h window: a ward is "connected" only while their last message is < 24h
 * old. Once it lapses they must re-join, so we keep polling Twilio while closed
 * (catches the re-join) and short-circuit only while the window is open.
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
  // Window still open (recent message) — no need to hit Twilio.
  if (ward.lastSeenAt && Date.now() - Date.parse(ward.lastSeenAt) < DAY) return ward;

  const accountSid = process.env.TWILIO_ACCOUNT_SID;
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  if (!accountSid || !authToken) return ward;

  try {
    const client = twilio(accountSid, authToken);
    const from = `whatsapp:+${ward.whatsapp.replace(/\D/g, '')}`;
    // A message counts only if it's both AFTER setup (no stale prior "join")
    // AND within the last 24h (the live service window).
    const afterMs = Math.max(ward.setupAt ? Date.parse(ward.setupAt) : 0, Date.now() - DAY);
    const msgs = await client.messages.list({ from, limit: 1, dateSentAfter: new Date(afterMs) });
    const latest = msgs[0];
    if (latest) {
      const lastSeenAt = latest.dateSent ? new Date(latest.dateSent).toISOString() : new Date().toISOString();
      const set: Record<string, string> = { lastSeenAt };
      if (!ward.joinedAt) set.joinedAt = lastSeenAt;
      await db.collection('ward').updateOne({ digits: ward.digits }, { $set: set });
      return { ...ward, ...set };
    }
  } catch {
    /* best-effort — Twilio hiccup shouldn't break the dashboard poll */
  }
  return ward; // no recent message → window closed / not joined
}
