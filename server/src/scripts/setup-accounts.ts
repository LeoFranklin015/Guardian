/**
 * Set up persistent dev accounts for the on-chain lifecycle (Base Sepolia).
 *
 * - AGENT_PRIVATE_KEY        — the agent's operating-wallet key (part of the real
 *                              architecture; the agent always holds its own key).
 * - DEV_GUARDIAN_PRIVATE_KEY — a dev-only stand-in for the guardian, who in
 *                              production connects via MetaMask in the dashboard.
 *
 * Generates the keys if absent (appends to ../.env), then prints the derived
 * MetaMask Smart Account addresses. Fund the GUARDIAN smart account with testnet
 * USDC — that's the delegator whose funds the delegation moves.
 */
import { appendFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { privateKeyToAccount, generatePrivateKey } from 'viem/accounts';
import { smartAccountFromKey } from '../chain/smartAccounts.js';
import { CHAIN, USDC_BASE_SEPOLIA } from '../chain/config.js';

const envPath = resolve(process.cwd(), '../.env');

function ensureKey(name: string): `0x${string}` {
  const existing = process.env[name];
  if (existing && existing.startsWith('0x') && existing.length === 66) {
    return existing as `0x${string}`;
  }
  const key = generatePrivateKey();
  appendFileSync(envPath, `${name}=${key}\n`);
  console.log(`Generated ${name} → appended to .env`);
  return key;
}

const agentKey = ensureKey('AGENT_PRIVATE_KEY');
const guardianKey = ensureKey('DEV_GUARDIAN_PRIVATE_KEY');

const agentOwner = privateKeyToAccount(agentKey);
const guardianOwner = privateKeyToAccount(guardianKey);

const guardian = await smartAccountFromKey(guardianKey);
const agent = await smartAccountFromKey(agentKey);

console.log(`\n=== Dev accounts — ${CHAIN.name} (${CHAIN.id}) ===`);
console.log(`Guardian owner EOA:  ${guardianOwner.address}`);
console.log(`Guardian SMART acct: ${guardian.address}`);
console.log(`   ^ FUND THIS with testnet USDC (${USDC_BASE_SEPOLIA})`);
console.log(`Agent owner EOA:     ${agentOwner.address}`);
console.log(`Agent SMART acct:    ${agent.address}`);
console.log(`\nFaucets: USDC → https://faucet.circle.com (Base Sepolia)`);
console.log(`         ETH  → https://www.alchemy.com/faucets/base-sepolia`);
