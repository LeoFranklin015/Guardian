/**
 * Per-key (per-ward) serial task queue.
 *
 * Twilio's inbound webhook must respond within ~15s, but a real purchase
 * (intent → x402 → 1Shot settlement) can take longer. So instead of replying
 * inline (or sending a "processing…" placeholder), we answer the webhook
 * instantly and run the work here, sending the real result via the outbound
 * Twilio API once it's ready.
 *
 * Tasks for the SAME ward run one at a time — this keeps replies in order and
 * prevents two delegation redemptions for the same ward from racing (which
 * could collide on salts/nonces). Different wards run concurrently.
 */
const chains = new Map<string, Promise<void>>();

export function enqueue(key: string, task: () => Promise<void>): void {
  const prev = chains.get(key) ?? Promise.resolve();
  const next = prev
    .then(() => task())
    .catch((err) => console.error(`[queue] task failed for ${key}:`, err));
  chains.set(key, next);
  // Drop the chain once it drains so the map doesn't grow unbounded.
  void next.finally(() => {
    if (chains.get(key) === next) chains.delete(key);
  });
}
