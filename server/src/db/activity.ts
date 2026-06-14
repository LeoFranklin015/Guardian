import { getDb } from './mongo.js';

/** A structured agent event for the dashboard's Activity feed. */
export interface AgentEvent {
  kind: 'purchase' | 'refused' | 'flagged';
  title: string;
  detail: string;
  amountUsdc?: string;
  txHash?: string;
  reason?: string;
}

let seq = 0;

/** Persist an agent event to Mongo so the guardian dashboard reflects it. Best-effort. */
export async function recordActivity(e: AgentEvent): Promise<void> {
  try {
    const db = await getDb();
    const at = new Date().toISOString();
    const id = `a_${Date.now()}_${seq++}`;
    await db.collection('activity').insertOne({ id, at, ...e });
    if (e.kind === 'flagged') {
      await db.collection('alerts').insertOne({
        id: `al_${Date.now()}_${seq++}`,
        at,
        message: e.detail,
        reasons: e.reason ? [e.reason] : [],
        status: 'pending',
      });
    }
  } catch {
    /* best-effort — never block the ward's reply */
  }
}
