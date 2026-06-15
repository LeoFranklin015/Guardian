import type { Address } from 'viem';

/** A seller's listing — the unit a buyer's agent purchases via x402. */
export interface Listing {
  id: string; // "lst_<n>"
  sellerId: string;
  sellerName: string;
  name: string;
  description: string;
  /** Price in USDC as a decimal string, e.g. "2.50". */
  priceUsdc: string;
  /** Address the x402 payment settles to (checksummed). */
  payTo: Address;
  /** What the buyer receives on payment (e.g. a voucher code, receipt, or digital resource). */
  deliverable: string;
  createdAt: number;
}

/** Input to create a listing (id/createdAt are assigned by the store). */
export type ListingInput = Omit<Listing, 'id' | 'createdAt' | 'payTo'> & { payTo: string };

/**
 * Swappable persistence for listings. In-memory now; a JSON-file or DB impl can
 * drop in later for the seller dashboard without touching callers.
 */
export interface ListingStore {
  create(input: ListingInput): Listing;
  get(id: string): Listing | undefined;
  list(): Listing[];
  bySeller(sellerId: string): Listing[];
  /** Replace the whole catalog (used to live-reload from the DB without a restart). */
  reset(inputs: ListingInput[]): void;
}
