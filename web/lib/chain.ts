// Browser-side MetaMask Smart Accounts Kit grant.
//
// Mirrors the backend's `grantUsdcDelegation` (server/src/chain/delegation.ts) exactly,
// but the signer is the guardian's MetaMask wallet instead of a dev private key.
// The guardian connects MetaMask → we build their Hybrid smart account → they sign ONE
// scoped delegation (ERC-20 transfer cap on USDC) to the 1Shot relayer target. That signed
// delegation IS the on-chain bound: the ERC20TransferAmount enforcer accumulates across
// redemptions and reverts once the cap is hit.

import {
  createPublicClient, createWalletClient, custom, http, parseUnits,
  type Address, type Hex,
} from "viem";
import { baseSepolia } from "viem/chains";
import {
  createDelegation, Implementation, ScopeType, toMetaMaskSmartAccount,
  type MetaMaskSmartAccount,
} from "@metamask/smart-accounts-kit";
import { encodeDelegations } from "@metamask/smart-accounts-kit/utils";

// Same constants as the backend (server/src/chain/config.ts). Overridable via env.
const RPC_URL = process.env.NEXT_PUBLIC_RPC_URL ?? "https://sepolia.base.org";
export const USDC = (process.env.NEXT_PUBLIC_USDC_ADDRESS ?? "0x036CbD53842c5426634e7929541eC2318f3dCF7e") as Address;
export const DELEGATE = (process.env.NEXT_PUBLIC_DELEGATE_ADDRESS ?? "0xf1ef956eff4181Ce913b664713515996858B9Ca9") as Address;
export const API_BASE = process.env.NEXT_PUBLIC_API_BASE ?? "";
const USDC_DECIMALS = 6;
const BASE_SEPOLIA_HEX = "0x14a34"; // 84532

interface Eip1193 {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
}
function getEthereum(): Eip1193 | undefined {
  if (typeof window === "undefined") return undefined;
  return (window as unknown as { ethereum?: Eip1193 }).ethereum;
}

const publicClient = createPublicClient({ chain: baseSepolia, transport: http(RPC_URL) });

async function ensureBaseSepolia(eth: Eip1193) {
  try {
    await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: BASE_SEPOLIA_HEX }] });
  } catch (e) {
    const code = (e as { code?: number })?.code;
    if (code === 4902) {
      await eth.request({
        method: "wallet_addEthereumChain",
        params: [{
          chainId: BASE_SEPOLIA_HEX,
          chainName: "Base Sepolia",
          nativeCurrency: { name: "Sepolia Ether", symbol: "ETH", decimals: 18 },
          rpcUrls: ["https://sepolia.base.org"],
          blockExplorerUrls: ["https://sepolia.basescan.org"],
        }],
      });
    } else if (code === 4001) {
      throw new Error("Network switch rejected in MetaMask.");
    }
    // other errors (e.g. already on chain) are non-fatal
  }
}

export interface Connection {
  owner: Address; // the connected MetaMask EOA (delegation owner / signer)
  smartAccount: MetaMaskSmartAccount;
  smartAccountAddress: Address; // the guardian's smart account (delegator)
}

/** Connect MetaMask, ensure Base Sepolia, and build the guardian's Hybrid smart account. */
export async function connectGuardian(): Promise<Connection> {
  const eth = getEthereum();
  if (!eth) throw new Error("MetaMask not found — install the MetaMask extension to grant a delegation.");

  const accounts = (await eth.request({ method: "eth_requestAccounts" })) as string[];
  const owner = accounts?.[0] as Address | undefined;
  if (!owner) throw new Error("No account returned by MetaMask.");

  await ensureBaseSepolia(eth);

  const walletClient = createWalletClient({ account: owner, chain: baseSepolia, transport: custom(eth) });
  const smartAccount = await toMetaMaskSmartAccount({
    // baseSepolia (OP-stack) is a structural superset of the generic viem Client the
    // kit is typed against; cast only at this boundary (same as the backend).
    client: publicClient as never,
    implementation: Implementation.Hybrid,
    deployParams: [owner, [], [], []],
    deploySalt: "0x",
    signer: { walletClient },
  });

  return { owner, smartAccount, smartAccountAddress: smartAccount.address as Address };
}

/** Rebuild the connection WITHOUT a popup if the wallet already authorized this site. */
export async function restoreConnection(): Promise<Connection | null> {
  const eth = getEthereum();
  if (!eth) return null;
  const accounts = (await eth.request({ method: "eth_accounts" })) as string[];
  const owner = accounts?.[0] as Address | undefined;
  if (!owner) return null;
  const walletClient = createWalletClient({ account: owner, chain: baseSepolia, transport: custom(eth) });
  const smartAccount = await toMetaMaskSmartAccount({
    client: publicClient as never,
    implementation: Implementation.Hybrid,
    deployParams: [owner, [], [], []],
    deploySalt: "0x",
    signer: { walletClient },
  });
  return { owner, smartAccount, smartAccountAddress: smartAccount.address as Address };
}

export interface Grant {
  guardianSmartAccount: Address;
  owner: Address;
  delegate: Address;
  capUsdc: string;
  maxAmount: string; // atomic (6dp)
  delegationManager: Address;
  permissionContext: Hex; // encoded signed delegation — what the relayer redeems
  signature: Hex;
  signedAt: number;
}

/**
 * Guardian signs the scoped delegation in MetaMask (EIP-712 popup) and we encode it.
 * `capUsdc` is the human cap, e.g. "10" → 10_000000 atomic on USDC's 6 decimals.
 */
export async function grantUsdcDelegation(conn: Connection, capUsdc: string): Promise<Grant> {
  const maxAmount = parseUnits(capUsdc, USDC_DECIMALS);
  const delegation = createDelegation({
    environment: conn.smartAccount.environment,
    from: conn.smartAccount.address,
    to: DELEGATE,
    scope: { type: ScopeType.Erc20TransferAmount, tokenAddress: USDC, maxAmount },
  });
  const signature = await conn.smartAccount.signDelegation({ delegation }); // ← MetaMask popup
  const permissionContext = encodeDelegations([{ ...delegation, signature }]);

  return {
    guardianSmartAccount: conn.smartAccountAddress,
    owner: conn.owner,
    delegate: DELEGATE,
    capUsdc,
    maxAmount: maxAmount.toString(),
    delegationManager: conn.smartAccount.environment.DelegationManager as Address,
    permissionContext,
    signature,
    signedAt: Date.now(),
  };
}

/** Persist the signed grant to the backend. Throws if the POST fails so the UI can report it. */
export async function persistGrant(grant: Grant, bounds: unknown): Promise<void> {
  try {
    localStorage.setItem("aegis.grant", JSON.stringify({ grant, bounds }));
  } catch { /* ignore quota/SSR */ }
  if (!API_BASE) throw new Error("NEXT_PUBLIC_API_BASE is not set — cannot save the grant to the database.");
  const res = await fetch(`${API_BASE}/api/grant`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ grant, bounds }),
  });
  if (!res.ok) {
    const msg = (await res.json().catch(() => ({}))).error ?? `HTTP ${res.status}`;
    throw new Error(`Failed to save grant: ${msg}`);
  }
}
