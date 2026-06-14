import { getDb } from './mongo.js';

/** A structured agent event for the dashboard's Activity feed. */
export interface AgentEvent {
  kind: 'purchase' | 'refused' | 'flagged';
  title: string;
  detail: string;
  amountUsdc?: string;
  txHash?: string;
  reason?: string;
  guardian?: string; // owner EOA (lowercased) — scopes the event to a guardian
  ward?: string; // ward whatsapp — which ward this was for
  listingId?: string; // the item the ward wanted (so the guardian can approve it)
  qty?: number;
}

let seq = 0;

/** Persist an agent event to Mongo so the guardian dashboard reflects it. Best-effort.
 *  refused/flagged events also raise a PENDING alert the guardian can approve → execute. */
export async function recordActivity(e: AgentEvent): Promise<void> {
  try {
    const db = await getDb();
    const at = new Date().toISOString();
    const id = `a_${Date.now()}_${seq++}`;
    const guardian = e.guardian ? e.guardian.toLowerCase() : undefined;
    await db.collection('activity').insertOne({ id, at, ...e, guardian });
    if (e.kind === 'flagged' || e.kind === 'refused') {
      await db.collection('alerts').insertOne({
        id: `al_${Date.now()}_${seq++}`,
        at,
        kind: e.kind,
        message: e.title,
        reasons: e.reason ? [e.reason] : [],
        status: 'pending',
        guardian,
        ward: e.ward,
        listingId: e.listingId, // lets the guardian approve + execute this exact purchase
        qty: e.qty ?? 1,
      });
    }
  } catch {
    /* best-effort — never block the ward's reply */
  }
}
