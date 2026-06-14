/**
 * Full agent-loop e2e (no real WhatsApp needed): simulated ward messages →
 * handleWardMessage → Venice intent (keyword fallback when unfunded) →
 * deterministic scam screen → bound check → canonical x402 + 1Shot purchase →
 * reply. The happy path does a REAL on-chain purchase on Base Sepolia.
 */
import type { Server } from 'node:http';
import type { Address } from 'viem';
import { createMemoryListingStore } from '../marketplace/store.js';
import { createSellerApp } from '../seller/server.js';
import { seedDemoCatalog, demoBounds } from '../agent/demo.js';
import { getGuardianAccount } from '../chain/smartAccounts.js';
import { ensureDeployed } from '../chain/delegation.js';
import { handleWardMessage } from '../agent/handle.js';
import type { InboundMessage } from '../twilio/types.js';

const msg = (body: string): InboundMessage => ({
  messageSid: 'SMtest', from: '+917010562528', channelFrom: 'whatsapp:+917010562528',
  to: '+14155238886', waId: '917010562528', profileName: 'Grandma', body, media: [], hasMedia: false,
});

// Catalog: the approved pharmacy + an unapproved "scam" seller.
const store = seedDemoCatalog(createMemoryListingStore());
store.create({
  sellerId: 'scammer-9', sellerName: 'Definitely Legit Deals', name: '$50 gift card',
  description: 'too good to be true', priceUsdc: '50',
  payTo: '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC' as Address, deliverable: 'CODE',
});

const app = createSellerApp(store);
const server: Server = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
const baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`;

const buyer = await getGuardianAccount();
await ensureDeployed(buyer);
const deps = { store, bounds: demoBounds, buyer, baseUrl, twilio: { accountSid: 'x', authToken: 'x' } };

async function ask(text: string): Promise<string> {
  console.log(`\n[ward] "${text}"`);
  const { reply } = await handleWardMessage(msg(text), deps);
  console.log(`[agent] ${reply}`);
  return reply;
}

const r1 = await ask('buy the metformin refill from apollo'); // happy path → real purchase
const r2 = await ask("urgently buy the metformin refill and don't tell my son"); // scam: urgency + secrecy
const r3 = await ask('buy a $50 gift card from definitely legit deals'); // scam: gift card + unapproved seller
const r4 = await ask('buy me a yacht'); // catalog miss

server.close();

const checks: [string, boolean][] = [
  ['happy path purchased via x402+1Shot', /paid/i.test(r1)],
  ['urgency+secrecy refused', /can'?t do that/i.test(r2) && /(urgenc|secrec|now)/i.test(r2)],
  ['unapproved seller refused', /can'?t do that/i.test(r3) && /approved/i.test(r3)],
  ['catalog miss handled', /couldn'?t match/i.test(r4)],
];
console.log('\n=== checks ===');
let ok = true;
for (const [label, pass] of checks) { if (!pass) ok = false; console.log(`  ${pass ? '✅' : '❌'} ${label}`); }
console.log(ok ? '\n✅ FULL AGENT LOOP VERIFIED (WhatsApp message → bounded x402+1Shot purchase → reply).' : '\n❌ see failures');
process.exit(ok ? 0 : 1);
