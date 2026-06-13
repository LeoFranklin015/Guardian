import type { Listing } from '../marketplace/types.js';

/** The guardian's plain-language bound — compiles to delegation caveats on-chain. */
export interface PurchaseBounds {
  /** Total budget cap (decimal USDC). */
  capUsdc: string;
  /** Optional per-purchase limit (decimal USDC). */
  perTxLimitUsdc?: string;
  /** Whitelisted seller ids the agent may buy from. */
  allowedSellers: string[];
  /** Unix ms; purchases after this are refused (delegation expiry). */
  expiresAt: number;
}

export interface PurchaseIntent {
  listing: Listing;
  qty: number;
}

export interface PurchaseContext {
  /** USDC already spent against this bound (decimal). */
  spentUsdc: string;
  /** Current time (unix ms) — injectable for testing. */
  now: number;
}

export interface PurchaseDecision {
  allowed: boolean;
  reason?: string;
  /** Computed order total (decimal USDC). */
  totalUsdc: string;
}
