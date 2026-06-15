import { isAddress, getAddress } from 'viem';
import type { Listing, ListingInput, ListingStore } from './types.js';

const PRICE_RE = /^\d+(\.\d{1,6})?$/; // up to 6 decimals (USDC)

function validate(input: ListingInput): void {
  if (!input.name || input.name.trim() === '') throw new Error('Listing name is required');
  if (!input.sellerId || input.sellerId.trim() === '') throw new Error('sellerId is required');
  if (!PRICE_RE.test(input.priceUsdc) || Number(input.priceUsdc) <= 0) {
    throw new Error(`Invalid price "${input.priceUsdc}" — must be a positive USDC amount`);
  }
  if (!isAddress(input.payTo)) throw new Error(`Invalid payTo address "${input.payTo}"`);
}

/** In-memory listing store (swap for a JSON-file/DB impl behind ListingStore later). */
export function createMemoryListingStore(): ListingStore {
  const byId = new Map<string, Listing>();
  let seq = 0;

  function create(input: ListingInput): Listing {
    validate(input);
    seq += 1;
    const listing: Listing = {
      id: `lst_${seq}`,
      sellerId: input.sellerId,
      sellerName: input.sellerName,
      name: input.name.trim(),
      description: input.description,
      priceUsdc: input.priceUsdc,
      payTo: getAddress(input.payTo),
      deliverable: input.deliverable,
      createdAt: Date.now(),
    };
    byId.set(listing.id, listing);
    return listing;
  }

  return {
    create,
    get(id) {
      return byId.get(id);
    },
    list() {
      return [...byId.values()];
    },
    bySeller(sellerId) {
      return [...byId.values()].filter((l) => l.sellerId === sellerId);
    },
    reset(inputs) {
      byId.clear();
      seq = 0;
      for (const input of inputs) create(input);
    },
  };
}
