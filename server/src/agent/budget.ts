import { erc20Abi, formatUnits } from 'viem';
import { publicClient } from '../chain/clients.js';
import { USDC_BASE_SEPOLIA, USDC_DECIMALS } from '../chain/config.js';
import { getDb } from '../db/mongo.js';

export interface BudgetSummary {
  cap: number; // the guardian's budget cap (USDC)
  spent: number; // USDC spent against the current grant
  remaining: number; // cap - spent, floored at 0
  walletUsdc?: number; // actual USDC in the spending account (the real on-chain ceiling)
  available: number; // what can actually be spent right now
}

/**
 * USDC this ward has spent against their CURRENT grant. Scoped by grant time
 * (`sinceMs`) because a re-grant resets the on-chain period — counting spend
 * from before the latest grant would diverge from the on-chain allowance.
 */
export async function loadSpentUsdc(ward?: string, guardian?: string, sinceMs?: number): Promise<number> {
  try {
    const db = await getDb();
    const q: Record<string, unknown> = { kind: 'purchase' };
    if (guardian) q.guardian = guardian.toLowerCase();
    if (ward) q.ward = ward;
    const rows = (await db.collection('activity').find(q).toArray()) as { at?: string; amountUsdc?: string }[];
    return rows
      .filter((r) => sinceMs == null || (r.at ? Date.parse(r.at) >= sinceMs : true))
      .reduce((s, r) => s + (Number(r.amountUsdc) || 0), 0);
  } catch {
    return 0;
  }
}

/** Budget summary for a ward: cap, spent, remaining, and the on-chain wallet ceiling. */
export async function loadWardBudget(opts: {
  capUsdc: string;
  ward?: string;
  guardian?: string;
  sinceMs?: number;
  smartAccount?: string; // read its real USDC balance — you can't spend more than it holds
}): Promise<BudgetSummary> {
  const cap = Number(opts.capUsdc) || 0;
  const spent = await loadSpentUsdc(opts.ward, opts.guardian, opts.sinceMs);
  const remaining = Math.max(0, cap - spent);

  let walletUsdc: number | undefined;
  if (opts.smartAccount) {
    try {
      const bal = await publicClient.readContract({
        address: USDC_BASE_SEPOLIA,
        abi: erc20Abi,
        functionName: 'balanceOf',
        args: [opts.smartAccount as `0x${string}`],
      });
      walletUsdc = Number(formatUnits(bal, USDC_DECIMALS));
    } catch {
      /* RPC hiccup shouldn't break the reply */
    }
  }

  const available = walletUsdc != null ? Math.min(remaining, walletUsdc) : remaining;
  return { cap, spent, remaining, walletUsdc, available };
}

const f = (n: number) => `$${n.toFixed(2)}`;

/** Plain-language budget reply for the ward. */
export function budgetReply(b: BudgetSummary): string {
  // If the wallet holds less than the remaining budget, that's the real ceiling.
  const note = b.walletUsdc != null && b.walletUsdc < b.remaining ? ` (${f(b.available)} available to spend right now)` : '';
  return `💰 Your budget is ${f(b.cap)}. You've used ${f(b.spent)}, so you have ${f(b.remaining)} left${note}.`;
}
