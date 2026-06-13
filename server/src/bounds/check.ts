import { parseUnits, formatUnits } from 'viem';
import { USDC_DECIMALS } from '../chain/config.js';
import type { PurchaseBounds, PurchaseContext, PurchaseDecision, PurchaseIntent } from './types.js';

const usdc = (v: string) => parseUnits(v, USDC_DECIMALS);

/**
 * Pure refusal logic — the bound the agent cannot cross. Mirrors the on-chain
 * caveats (cap, per-tx limit, allowed sellers, expiry) so the agent refuses
 * before ever attempting an out-of-bounds payment. Same checks the redemption
 * enforcer would revert on, surfaced as a clear reason for the ward/guardian.
 */
export function checkPurchase(
  intent: PurchaseIntent,
  bounds: PurchaseBounds,
  ctx: PurchaseContext,
): PurchaseDecision {
  const totalMicro = usdc(intent.listing.priceUsdc) * BigInt(intent.qty);
  const totalUsdc = formatUnits(totalMicro, USDC_DECIMALS);
  const deny = (reason: string): PurchaseDecision => ({ allowed: false, reason, totalUsdc });

  if (ctx.now > bounds.expiresAt) return deny('the spending permission has expired');

  if (!bounds.allowedSellers.includes(intent.listing.sellerId)) {
    return deny(`seller "${intent.listing.sellerName}" is not on the approved list`);
  }

  if (bounds.perTxLimitUsdc !== undefined && totalMicro > usdc(bounds.perTxLimitUsdc)) {
    return deny(`over the per-transaction limit of ${bounds.perTxLimitUsdc} USDC`);
  }

  if (usdc(ctx.spentUsdc) + totalMicro > usdc(bounds.capUsdc)) {
    return deny(`over the remaining budget cap of ${bounds.capUsdc} USDC`);
  }

  return { allowed: true, totalUsdc };
}
