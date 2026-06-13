import type { Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { Implementation, toMetaMaskSmartAccount, type MetaMaskSmartAccount } from '@metamask/smart-accounts-kit';
import { publicClient } from './clients.js';

function requireKey(name: string): Hex {
  const v = process.env[name];
  if (!v || !v.startsWith('0x') || v.length !== 66) {
    throw new Error(`${name} is missing/invalid in .env (run \`npm run setup:accounts\`).`);
  }
  return v as Hex;
}

/** Build a Hybrid MetaMask Smart Account from an owner private key. */
export async function smartAccountFromKey(privateKey: Hex): Promise<MetaMaskSmartAccount> {
  const owner = privateKeyToAccount(privateKey);
  return toMetaMaskSmartAccount({
    // baseSepolia (OP-stack) adds a `deposit` tx variant to its Block formatter,
    // so our PublicClient is a structural superset of the generic viem Client the
    // kit is typed against. Runtime is unaffected; cast only at this boundary.
    client: publicClient as any,
    implementation: Implementation.Hybrid,
    deployParams: [owner.address, [], [], []],
    deploySalt: '0x',
    signer: { account: owner },
  });
}

/** The guardian (delegator). Dev stand-in for the MetaMask-connected guardian. */
export const getGuardianAccount = () => smartAccountFromKey(requireKey('DEV_GUARDIAN_PRIVATE_KEY'));

/** The agent operating account (delegate + x402 payer). */
export const getAgentAccount = () => smartAccountFromKey(requireKey('AGENT_PRIVATE_KEY'));
