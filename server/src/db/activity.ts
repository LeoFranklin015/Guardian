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
}

let seq = 0;

/** Persist an agent event to Mongo so the guardian dashboard reflects it. Best-effort. */
export async function recordActivity(e: AgentEvent): Promise<void> {
  try {
    const db = await getDb();
    const at = new Date().toISOString();
    const id = `a_${Date.now()}_${seq++}`;
    const guardian = e.guardian ? e.guardian.toLowerCase() : undefined;
    await db.collection('activity').insertOne({ id, at, ...e, guardian });
    if (e.kind === 'flagged') {
      await db.collection('alerts').insertOne({
        id: `al_${Date.now()}_${seq++}`,
        at,
        message: e.detail,
        reasons: e.reason ? [e.reason] : [],
        status: 'pending',
        guardian,
        ward: e.ward,
      });
    }
  } catch {
    /* best-effort — never block the ward's reply */
  }
}
