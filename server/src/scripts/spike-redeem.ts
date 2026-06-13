/**
 * SPIKE — P1 redemption lifecycle on Base Sepolia (CLAUDE.md §11.2).
 *
 * Proves the spine: guardian grants a 10-USDC-capped delegation → agent redeems
 * an in-bounds transfer (settles) → agent attempts an over-cap transfer (REVERTS,
 * guardian funds untouched). Submitted as sponsored ERC-4337 userOps via Pimlico.
 *
 * Prereqs: PIMLICO_API_KEY (+ optional PIMLICO_SPONSORSHIP_POLICY_ID) in .env,
 * and the guardian smart account funded with >= 2 test USDC.
 */
import { parseUnits, formatUnits } from 'viem';
import { getGuardianAccount, getAgentAccount } from '../chain/smartAccounts.js';
import { grantUsdcDelegation, redeemUsdcTransfer, usdcBalance, ensureDeployed } from '../chain/delegation.js';
import { CHAIN, USDC_DECIMALS } from '../chain/config.js';

function ok(cond: unknown, msg: string): void {
  if (!cond) {
    console.error(`❌ ${msg}`);
    process.exit(1);
  }
  console.log(`✅ ${msg}`);
}
const usdc = (n: number) => parseUnits(String(n), USDC_DECIMALS);
const fmt = (b: bigint) => formatUnits(b, USDC_DECIMALS);

if (!process.env.PIMLICO_API_KEY) {
  console.error('Set PIMLICO_API_KEY in .env first (free key at dashboard.pimlico.io).');
  process.exit(1);
}

const guardian = await getGuardianAccount();
const agent = await getAgentAccount();
console.log(`Chain:    ${CHAIN.name} (${CHAIN.id})`);
console.log(`Guardian: ${guardian.address}`);
console.log(`Agent:    ${agent.address}\n`);

const gBal0 = await usdcBalance(guardian.address);
console.log(`Guardian USDC balance: ${fmt(gBal0)}`);
if (gBal0 < usdc(2)) {
  console.error(`\n⚠️  Fund the guardian with >= 2 test USDC, then re-run:`);
  console.error(`    ${guardian.address}`);
  console.error('    Faucet: https://faucet.circle.com (Base Sepolia)');
  process.exit(1);
}

console.log('\nDeploying guardian (delegator) on-chain if needed...');
await ensureDeployed(guardian);

console.log('Guardian granting agent a 10-USDC-capped delegation...');
const delegation = await grantUsdcDelegation(guardian, agent.address, usdc(10));
ok(delegation.delegate.toLowerCase() === agent.address.toLowerCase(), 'agent is the delegate');

// ---- IN-BOUNDS: transfer 1 USDC guardian -> agent ----
const recipient = agent.address;
const rBal0 = await usdcBalance(recipient);
console.log('\n[in-bounds] Redeeming a 1 USDC transfer...');
const hash = await redeemUsdcTransfer(agent, delegation, recipient, usdc(1));
console.log(`  userOp settled: ${hash}`);
const gBal1 = await usdcBalance(guardian.address);
const rBal1 = await usdcBalance(recipient);
ok(gBal1 === gBal0 - usdc(1), `guardian balance fell by 1 USDC (${fmt(gBal0)} -> ${fmt(gBal1)})`);
ok(rBal1 === rBal0 + usdc(1), `recipient balance rose by 1 USDC (${fmt(rBal0)} -> ${fmt(rBal1)})`);

// ---- OUT-OF-BOUNDS: 50 USDC exceeds the 10 USDC cap -> must revert ----
console.log('\n[out-of-bounds] Attempting a 50 USDC transfer (over the 10 USDC cap)...');
let reverted = false;
try {
  await redeemUsdcTransfer(agent, delegation, recipient, usdc(50));
} catch (e) {
  reverted = true;
  console.log(`  reverted as expected: ${(e as Error).message.split('\n')[0]}`);
}
const gBal2 = await usdcBalance(guardian.address);
ok(reverted, 'over-cap redemption was REJECTED by the caveat enforcer');
ok(gBal2 === gBal1, 'guardian balance unchanged after the rejected attempt (the bound holds)');

console.log('\n✅ P1 REDEMPTION LIFECYCLE VERIFIED — in-bounds transfer settled; out-of-bounds reverted by construction.');
