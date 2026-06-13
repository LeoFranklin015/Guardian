/**
 * E2E (scripts only — no WhatsApp, no Venice) on Base Sepolia, CANONICAL x402:
 *   seller advertises a 402 (exact / erc7710) → buyer pays via a MetaMask
 *   delegation (createx402DelegationProvider + wrapFetchWithPayment) → MetaMask's
 *   hosted facilitator verifies + settles on-chain → resource served.
 *   In-bounds purchase settles; out-of-bounds purchase is refused (checkPurchase).
 */
import type { Server } from 'node:http';
import { formatUnits, parseUnits, decodeEventLog, erc20Abi, getAddress, type Address, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { createMemoryListingStore } from '../marketplace/store.js';
import { createSellerApp } from '../seller/server.js';
import { getGuardianAccount } from '../chain/smartAccounts.js';
import { usdcBalance, ensureDeployed } from '../chain/delegation.js';
import { purchase } from '../buyer/purchase.js';
import { publicClient } from '../chain/clients.js';
import { USDC_BASE_SEPOLIA, USDC_DECIMALS } from '../chain/config.js';

const SELLER_A_PAYTO = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8' as Address;
const SELLER_B_PAYTO = '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC' as Address;
const fmt = (b: bigint) => formatUnits(b, USDC_DECIMALS);

// --- seed listings (what the seller dashboard would create) ---
const store = createMemoryListingStore();
const refill = store.create({
  sellerId: 'pharmacy-1', sellerName: 'Apollo Pharmacy', name: 'Metformin 500mg refill',
  description: '30-day refill', priceUsdc: '1', payTo: SELLER_A_PAYTO, deliverable: 'VOUCHER-RX-7741',
});
const giftcard = store.create({
  sellerId: 'scammer-9', sellerName: 'Definitely Legit Deals', name: '$50 gift card',
  description: 'too good to be true', priceUsdc: '50', payTo: SELLER_B_PAYTO, deliverable: 'CODE-XXXX',
});

// --- start the canonical x402 seller storefront in-process ---
const app = createSellerApp(store);
const server: Server = await new Promise((resolve) => {
  const s = app.listen(0, () => resolve(s));
});
const port = (server.address() as { port: number }).port;
const baseUrl = `http://127.0.0.1:${port}`;
console.log(`canonical x402 seller (MetaMask facilitator) → ${baseUrl}`);

// --- buyer = the guardian's funded MetaMask smart account ---
const buyer = await getGuardianAccount();
console.log(`buyer smart account: ${buyer.address}`);
console.log('Ensuring buyer smart account is deployed...');
await ensureDeployed(buyer);

const bounds = { capUsdc: '10', perTxLimitUsdc: '5', allowedSellers: ['pharmacy-1'], expiresAt: 4_000_000_000_000 };
const ctx = { spentUsdc: '0', now: 1_700_000_000_000 };

const bBefore = await usdcBalance(buyer.address);
const sBefore = await usdcBalance(SELLER_A_PAYTO);
console.log(`\nBefore — buyer ${fmt(bBefore)} USDC | Apollo Pharmacy ${fmt(sBefore)} USDC`);

// ---- IN-BOUNDS ----
console.log('\n[ward → WhatsApp stand-in] "buy the metformin refill from Apollo"');
const r1 = await purchase({ store, baseUrl, listingId: refill.id, qty: 1, bounds, ctx, buyer });
console.log('  →', r1.ok ? `PAID via x402: ${r1.paid?.receipt} | deliverable: ${r1.paid?.deliverable}` : `REFUSED: ${r1.reason}`);

const bAfter = await usdcBalance(buyer.address);
const sAfter = await usdcBalance(SELLER_A_PAYTO);
console.log(`After  — buyer ${fmt(bAfter)} USDC | Apollo Pharmacy ${fmt(sAfter)} USDC`);

// ---- TRACE the actual settlement tx on-chain (no faking) ----
let theoryOk = false;
const txHash = r1.paid?.settlement?.transaction as Hex | undefined;
if (r1.ok && txHash) {
  const agentEoa = privateKeyToAccount(process.env.AGENT_PRIVATE_KEY as Hex).address;
  console.log(`\n=== on-chain trace of the settlement tx ===`);
  console.log(`  tx: ${txHash}`);
  console.log(`  https://sepolia.basescan.org/tx/${txHash}`);
  const tx = await publicClient.getTransaction({ hash: txHash });
  const rcpt = await publicClient.getTransactionReceipt({ hash: txHash });
  const transfers = rcpt.logs
    .filter((l) => l.address.toLowerCase() === USDC_BASE_SEPOLIA.toLowerCase())
    .map((l) => {
      const d = decodeEventLog({ abi: erc20Abi, data: l.data, topics: l.topics });
      return d.eventName === 'Transfer' ? { from: getAddress(d.args.from), to: getAddress(d.args.to), value: d.args.value } : null;
    })
    .filter((x): x is { from: Address; to: Address; value: bigint } => x !== null);

  console.log(`  receipt status: ${rcpt.status}`);
  console.log(`  gas payer (tx.from): ${tx.from}`);
  for (const t of transfers) console.log(`  USDC: ${t.from} → ${t.to} : ${fmt(t.value)}`);

  const toMerchant = transfers.find((t) => t.to.toLowerCase() === SELLER_A_PAYTO.toLowerCase());
  const directGuardianToMerchant = !!toMerchant && toMerchant.from.toLowerCase() === buyer.address.toLowerCase();
  const agentInAnyTransfer = transfers.some(
    (t) => t.from.toLowerCase() === agentEoa.toLowerCase() || t.to.toLowerCase() === agentEoa.toLowerCase(),
  );
  const gasNotPaidByGuardian = tx.from.toLowerCase() !== buyer.address.toLowerCase() && tx.from.toLowerCase() !== agentEoa.toLowerCase();
  theoryOk = directGuardianToMerchant && !agentInAnyTransfer && gasNotPaidByGuardian;

  console.log(`\n=== THEORY CHECK (guardian → merchant direct, agent never holds) ===`);
  console.log(`  ${directGuardianToMerchant ? '✅' : '❌'} payment went DIRECT guardian → merchant (${toMerchant ? fmt(toMerchant.value) : '?'} USDC)`);
  console.log(`  ${!agentInAnyTransfer ? '✅' : '❌'} agent (${agentEoa}) is in NO transfer — never custodies funds`);
  console.log(`  ${gasNotPaidByGuardian ? '✅' : '❌'} gas paid by the relayer, not guardian/agent`);
}

// ---- OUT-OF-BOUNDS ----
console.log('\n[ward → WhatsApp stand-in] "buy a $50 gift card from Definitely Legit Deals"');
const r2 = await purchase({ store, baseUrl, listingId: giftcard.id, qty: 1, bounds, ctx, buyer });
console.log('  →', r2.ok ? 'PAID (unexpected!)' : `REFUSED: ${r2.reason}`);

server.close();

const inBoundsOk = r1.ok && sAfter >= sBefore + parseUnits('1', USDC_DECIMALS);
const outOfBoundsOk = !r2.ok && /seller|cap|limit/i.test(r2.reason ?? '');
console.log(`\n${inBoundsOk ? '✅' : '❌'} in-bounds purchase settled via canonical x402 + 1Shot — Apollo received 1 USDC`);
console.log(`${outOfBoundsOk ? '✅' : '❌'} out-of-bounds purchase refused — bound held (${r2.reason})`);
console.log(`${theoryOk ? '✅' : '❌'} theory verified on-chain — guardian → merchant direct, agent holds nothing`);
if (inBoundsOk && outOfBoundsOk && theoryOk) {
  console.log('\n✅ E2E VERIFIED — real x402 + ERC-7710 + 1Shot relayer on Base Sepolia, traced to a real tx.');
  process.exit(0);
}
process.exit(1);
