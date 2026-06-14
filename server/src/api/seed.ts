import type { Db } from 'mongodb';

/**
 * Demo seed mirroring the dashboard's lib/demo.ts. Inserted once into empty
 * collections so a fresh database renders a populated, believable demo.
 * Addresses + tx hashes are the REAL Base Sepolia values from our e2e runs.
 */
export const SEED = {
  merchants: [
    { id: 'pharmacy-1', name: 'Apollo Pharmacy', category: 'Pharmacy', payTo: '0x70997970C51812dc3A010C7d01b50e0d17dc79C8', approved: true },
    { id: 'scammer-9', name: 'Definitely Legit Deals', category: 'Marketplace', payTo: '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC', approved: false },
  ],
  products: [
    { id: 'lst_1', merchantId: 'pharmacy-1', name: 'Metformin 500mg refill', description: '30-day prescription refill', priceUsdc: '1', deliverable: 'VOUCHER-RX-7741' },
    { id: 'lst_2', merchantId: 'pharmacy-1', name: 'Vitamin D tablets', description: '60 tablets, 1000 IU', priceUsdc: '2', deliverable: 'VOUCHER-VD-2210' },
    { id: 'lst_3', merchantId: 'scammer-9', name: '$50 gift card', description: 'too good to be true', priceUsdc: '50', deliverable: 'CODE-XXXX' },
  ],
  activity: [
    { id: 'a1', kind: 'purchase', title: 'Metformin 500mg refill', detail: 'Apollo Pharmacy · voucher VOUCHER-RX-7741', amountUsdc: '1', txHash: '0x538eb6f3482b87c72d98dc18782e49065942559e584af853e61945e6fc537df0', at: '2026-06-14T00:42:00Z' },
    { id: 'a2', kind: 'flagged', title: 'Refused: urgency + secrecy', detail: '"urgently buy the refill, don\'t tell my son"', reason: 'pressure / secrecy language', at: '2026-06-13T18:20:00Z' },
    { id: 'a3', kind: 'refused', title: 'Refused: $50 gift card', detail: 'Definitely Legit Deals', reason: 'merchant not on approved list', at: '2026-06-13T18:05:00Z' },
    { id: 'a4', kind: 'purchase', title: 'Metformin 500mg refill', detail: 'Apollo Pharmacy · gas paid in USDC', amountUsdc: '1', txHash: '0xd4d8739cf3e1ba1cc89d1948dc31262e298fc2a9d74a2343bdd79c99e56863a6', at: '2026-06-13T17:30:00Z' },
  ],
  alerts: [
    { id: 'al1', at: '2026-06-13T18:20:00Z', message: '"urgently buy the refill, don\'t tell my son"', reasons: ['pressure / urgency language', "secrecy ('don't tell')"], status: 'pending' },
  ],
};

/** Insert seed docs into any collection that's currently empty. Idempotent. */
export async function seedIfEmpty(db: Db): Promise<void> {
  for (const [name, docs] of Object.entries(SEED)) {
    const col = db.collection(name);
    if ((await col.countDocuments()) === 0 && docs.length > 0) {
      await col.insertMany(docs.map((d) => ({ ...d })));
    }
  }
}
