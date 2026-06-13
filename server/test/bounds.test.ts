import { describe, it, expect } from 'vitest';
import { checkPurchase } from '../src/bounds/check.js';
import type { PurchaseBounds, PurchaseContext } from '../src/bounds/types.js';
import type { Listing } from '../src/marketplace/types.js';

const listing: Listing = {
  id: 'lst_1',
  sellerId: 'pharmacy-1',
  sellerName: 'Apollo Pharmacy',
  name: 'Metformin refill',
  description: '',
  priceUsdc: '2.50',
  payTo: '0x1111111111111111111111111111111111111111',
  deliverable: 'voucher',
  createdAt: 0,
};

const bounds: PurchaseBounds = {
  capUsdc: '10',
  perTxLimitUsdc: '5',
  allowedSellers: ['pharmacy-1', 'grocer-2'],
  expiresAt: 2_000_000_000_000,
};

const ctx: PurchaseContext = { spentUsdc: '0', now: 1_000_000_000_000 };

describe('checkPurchase', () => {
  it('allows an in-bounds purchase and computes the total', () => {
    const d = checkPurchase({ listing, qty: 1 }, bounds, ctx);
    expect(d.allowed).toBe(true);
    expect(d.totalUsdc).toBe('2.5');
  });

  it('computes total for quantity > 1', () => {
    const d = checkPurchase({ listing, qty: 2 }, bounds, ctx);
    expect(d.totalUsdc).toBe('5'); // 2.50 x 2
    expect(d.allowed).toBe(true);
  });

  it('refuses a seller not on the whitelist', () => {
    const d = checkPurchase({ listing: { ...listing, sellerId: 'scammer-9' }, qty: 1 }, bounds, ctx);
    expect(d.allowed).toBe(false);
    expect(d.reason).toMatch(/seller/i);
  });

  it('refuses over the per-transaction limit', () => {
    const d = checkPurchase({ listing, qty: 3 }, bounds, ctx); // 7.50 > 5
    expect(d.allowed).toBe(false);
    expect(d.reason).toMatch(/per-transaction|limit/i);
  });

  it('refuses when it would exceed the remaining budget cap', () => {
    const d = checkPurchase({ listing, qty: 1 }, bounds, { ...ctx, spentUsdc: '9' }); // 9 + 2.50 > 10
    expect(d.allowed).toBe(false);
    expect(d.reason).toMatch(/budget|cap/i);
  });

  it('refuses after expiry', () => {
    const d = checkPurchase({ listing, qty: 1 }, bounds, { ...ctx, now: 3_000_000_000_000 });
    expect(d.allowed).toBe(false);
    expect(d.reason).toMatch(/expired/i);
  });
});
