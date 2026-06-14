import type { Address } from 'viem';
import type { ListingStore } from '../marketplace/types.js';
import type { PurchaseBounds } from '../bounds/types.js';

const APOLLO_PAYTO = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8' as Address;

/** Seed the demo catalog (what the seller dashboard would create). */
export function seedDemoCatalog(store: ListingStore): ListingStore {
  store.create({
    sellerId: 'pharmacy-1', sellerName: 'Apollo Pharmacy', name: 'Metformin 500mg refill',
    description: '30-day refill', priceUsdc: '1', payTo: APOLLO_PAYTO, deliverable: 'VOUCHER-RX-7741',
  });
  store.create({
    sellerId: 'pharmacy-1', sellerName: 'Apollo Pharmacy', name: 'Vitamin D tablets',
    description: '60 tablets', priceUsdc: '2', payTo: APOLLO_PAYTO, deliverable: 'VOUCHER-VD-2210',
  });
  return store;
}

/** The guardian's bound (cap + per-tx limit + approved sellers + expiry). */
export const demoBounds: PurchaseBounds = {
  capUsdc: '10',
  perTxLimitUsdc: '5',
  allowedSellers: ['pharmacy-1'],
  expiresAt: 4_000_000_000_000,
};
