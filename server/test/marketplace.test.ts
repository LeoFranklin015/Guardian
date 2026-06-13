import { describe, it, expect } from 'vitest';
import { createMemoryListingStore } from '../src/marketplace/store.js';

const validInput = {
  sellerId: 'pharmacy-1',
  sellerName: 'Apollo Pharmacy',
  name: 'Metformin 500mg refill',
  description: '30-day refill',
  priceUsdc: '2.50',
  payTo: '0x1111111111111111111111111111111111111111',
  deliverable: 'voucher',
};

describe('listing store', () => {
  it('creates a listing with a generated id and checksummed payTo', () => {
    const store = createMemoryListingStore();
    const l = store.create(validInput);
    expect(l.id).toMatch(/^lst_/);
    expect(l.sellerId).toBe('pharmacy-1');
    expect(l.priceUsdc).toBe('2.50');
    expect(l.payTo).toBe('0x1111111111111111111111111111111111111111');
    expect(typeof l.createdAt).toBe('number');
  });

  it('gets a listing by id (undefined when missing)', () => {
    const store = createMemoryListingStore();
    const l = store.create(validInput);
    expect(store.get(l.id)?.name).toBe('Metformin 500mg refill');
    expect(store.get('lst_nope')).toBeUndefined();
  });

  it('lists all and filters by seller', () => {
    const store = createMemoryListingStore();
    store.create(validInput);
    store.create({ ...validInput, sellerId: 'shop-2', sellerName: 'Corner Shop', name: 'Bread' });
    expect(store.list()).toHaveLength(2);
    expect(store.bySeller('pharmacy-1')).toHaveLength(1);
    expect(store.bySeller('shop-2')[0]?.name).toBe('Bread');
  });

  it('rejects a non-positive or malformed price', () => {
    const store = createMemoryListingStore();
    expect(() => store.create({ ...validInput, priceUsdc: '0' })).toThrow(/price/i);
    expect(() => store.create({ ...validInput, priceUsdc: '-1' })).toThrow(/price/i);
    expect(() => store.create({ ...validInput, priceUsdc: 'abc' })).toThrow(/price/i);
  });

  it('rejects an invalid payTo address', () => {
    const store = createMemoryListingStore();
    expect(() => store.create({ ...validInput, payTo: 'not-an-address' })).toThrow(/address|payTo/i);
  });

  it('rejects an empty name', () => {
    const store = createMemoryListingStore();
    expect(() => store.create({ ...validInput, name: '  ' })).toThrow(/name/i);
  });
});
