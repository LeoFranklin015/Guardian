import type { MetaMaskSmartAccount } from '@metamask/smart-accounts-kit';
import { checkPurchase } from '../bounds/check.js';
import type { PurchaseBounds, PurchaseContext } from '../bounds/types.js';
import type { ListingStore } from '../marketplace/types.js';
import { payForListing, type PaidResult } from './pay.js';
import type { StoredGrant } from './storedGrantProvider.js';

export interface PurchaseResult {
  ok: boolean;
  reason?: string;
  totalUsdc?: string;
  listingName?: string;
  paid?: PaidResult;
}

/**
 * THE SEAM. Resolve a listing → check the guardian's bound (off-chain refusal)
 * → if allowed, pay via the canonical x402 + ERC-7710 flow → return a receipt;
 * else refuse with a reason. CLI, WhatsApp, and a future dashboard all call this.
 */
export async function purchase(opts: {
  store: ListingStore;
  baseUrl: string;
  listingId: string;
  qty: number;
  bounds: PurchaseBounds;
  ctx: PurchaseContext;
  /** Preferred: the guardian's stored delegation. Or a key-holding buyer account (e2e/legacy). */
  grant?: StoredGrant;
  buyer?: MetaMaskSmartAccount;
}): Promise<PurchaseResult> {
  const listing = opts.store.get(opts.listingId);
  if (!listing) return { ok: false, reason: 'unknown listing' };

  const decision = checkPurchase({ listing, qty: opts.qty }, opts.bounds, opts.ctx);
  if (!decision.allowed) {
    return { ok: false, reason: decision.reason, totalUsdc: decision.totalUsdc, listingName: listing.name };
  }

  const payer = opts.grant ? { grant: opts.grant } : opts.buyer ? { buyer: opts.buyer } : null;
  if (!payer) return { ok: false, reason: 'no payer (no grant or buyer account)' };

  const paid = await payForListing(opts.baseUrl, listing, payer, opts.qty);
  return { ok: true, totalUsdc: decision.totalUsdc, listingName: listing.name, paid };
}
