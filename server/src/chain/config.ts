import { baseSepolia } from 'viem/chains';

/**
 * Dev chain: Base Sepolia (84532). We prove the full delegation lifecycle here
 * (free, safe). The 1Shot relayer leg runs on Base MAINNET (8453) only — that's
 * a hard fact from `relayer_getCapabilities` — and is wired later for the bounty.
 */
export const CHAIN = baseSepolia;

/** Public RPC by default; override with BASE_SEPOLIA_RPC_URL for a faster/private node. */
export const RPC_URL = process.env.BASE_SEPOLIA_RPC_URL ?? 'https://sepolia.base.org';

/** Circle's official testnet USDC on Base Sepolia (6 decimals). */
export const USDC_BASE_SEPOLIA = '0x036CbD53842c5426634e7929541eC2318f3dCF7e' as const;

export const USDC_DECIMALS = 6;

/**
 * 1Shot permissionless relayer endpoints (gas-abstracted EIP-7710 relay, gas in USDC).
 * Testnet (.dev) supports Base Sepolia (84532) + Eth Sepolia (11155111); we build here.
 * Mainnet (.com) supports Ethereum (1) + Base (8453); used for the final 1Shot bounty.
 */
export const ONESHOT_RELAYER = {
  testnet: 'https://relayer.1shotapi.dev/relayers',
  mainnet: 'https://relayer.1shotapi.com/relayers',
} as const;

/** On Base Sepolia, the relayer's redemption is the same Circle USDC we already use. */
export const ONESHOT_RELAYER_URL = ONESHOT_RELAYER.testnet;
