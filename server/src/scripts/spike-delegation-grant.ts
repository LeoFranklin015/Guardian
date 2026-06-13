/**
 * SPIKE A3 — Can a scoped USDC delegation be granted with the agent's operating
 * account as the *delegate*, and stored? (CLAUDE.md §12 load-bearing assumption.)
 *
 * Off-chain: creates a guardian + agent MetaMask Smart Account, builds an
 * ERC-20 transfer-amount delegation capped at 10 USDC, the guardian signs it,
 * and we round-trip it through JSON (the "store the delegation context" step).
 * No funds, no deploy, no 1Shot — just proves the grant primitive works.
 */
import { parseUnits } from 'viem';
import { generatePrivateKey } from 'viem/accounts';
import { createDelegation, ScopeType } from '@metamask/smart-accounts-kit';
import { smartAccountFromKey } from '../chain/smartAccounts.js';
import { CHAIN, USDC_BASE_SEPOLIA, USDC_DECIMALS } from '../chain/config.js';

function assert(cond: unknown, msg: string): void {
  if (!cond) {
    console.error(`❌ ASSERT FAILED: ${msg}`);
    process.exit(1);
  }
  console.log(`✅ ${msg}`);
}

// Two throwaway accounts: the guardian (delegator) and the agent (delegate).
const guardian = await smartAccountFromKey(generatePrivateKey());
const agent = await smartAccountFromKey(generatePrivateKey());

console.log(`Chain:             ${CHAIN.name} (${CHAIN.id})`);
console.log(`Guardian account:  ${guardian.address}`);
console.log(`Agent account:     ${agent.address}`);
console.log(`DelegationManager: ${guardian.environment.DelegationManager}\n`);

const MAX = parseUnits('10', USDC_DECIMALS); // 10 USDC cap

const delegation = createDelegation({
  environment: guardian.environment,
  from: guardian.address,
  to: agent.address,
  scope: { type: ScopeType.Erc20TransferAmount, tokenAddress: USDC_BASE_SEPOLIA, maxAmount: MAX },
});

assert(delegation.delegate.toLowerCase() === agent.address.toLowerCase(), 'A3: the AGENT operating account is the delegate');
assert(delegation.delegator.toLowerCase() === guardian.address.toLowerCase(), 'the guardian is the delegator');
assert(Array.isArray(delegation.caveats) && delegation.caveats.length > 0, `delegation carries ${delegation.caveats.length} caveat(s) enforcing the USDC cap`);

const signature = await guardian.signDelegation({ delegation });
assert(typeof signature === 'string' && signature.startsWith('0x') && signature.length > 4, 'guardian signed the delegation');

const signed = { ...delegation, signature };

// "Store the delegation context": round-trip through JSON.
const json = JSON.stringify(signed);
const restored = JSON.parse(json);
assert(JSON.stringify(restored) === json, 'delegation context round-trips through JSON (storable)');
assert(restored.delegate.toLowerCase() === agent.address.toLowerCase(), 'restored delegation still names the agent as delegate');

console.log('\n✅ A3 VERIFIED — a scoped USDC delegation can be granted to the agent operating account and stored.');
console.log(`   Scope: ERC-20 transfer, max 10 USDC (${USDC_BASE_SEPOLIA}) on ${CHAIN.name}.`);
