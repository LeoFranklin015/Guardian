// Browser-side grant via ERC-7715 Advanced Permissions (MetaMask Flask).
//
// MetaMask blocks dApps from directly signing Delegation Framework delegations for
// its managed accounts. The sanctioned path is ERC-7715: we ask MetaMask for an
// `erc20-token-periodic` permission to the 1Shot relayer target; MetaMask shows its
// native permission UI, handles any EIP-7702 upgrade itself, and returns a signed
// permission `context` (the delegation). The agent redeems that context via 1Shot —
// USDC spends straight from the user's own MetaMask account.

import { createPublicClient, createWalletClient, custom, erc20Abi, formatUnits, http, parseUnits, type Address, type Hex } from "viem";
import { baseSepolia } from "viem/chains";
import { erc7715ProviderActions } from "@metamask/smart-accounts-kit/actions";

// Same constants as the backend (server/src/chain/config.ts). Overridable via env.
export const USDC = (process.env.NEXT_PUBLIC_USDC_ADDRESS ?? "0x036CbD53842c5426634e7929541eC2318f3dCF7e") as Address;
export const DELEGATE = (process.env.NEXT_PUBLIC_DELEGATE_ADDRESS ?? "0xf1ef956eff4181Ce913b664713515996858B9Ca9") as Address;
// The 1Shot relayer's fee-collector — must be an allowed payee or the relayer's
// USDC fee transfer fails the on-chain recipient lock (AllowedCalldataEnforcer).
export const FEE_COLLECTOR = (process.env.NEXT_PUBLIC_RELAYER_FEE_COLLECTOR ?? "0xE936e8FAf4A5655469182A49a505055B71C17604") as Address;
export const API_BASE = process.env.NEXT_PUBLIC_API_BASE ?? "";
const USDC_DECIMALS = 6;

// Read-only client for balance lookups (no wallet needed).
const publicClient = createPublicClient({ chain: baseSepolia, transport: http() });

/** An address's USDC balance on Base Sepolia, as a decimal string (e.g. "12.40"). */
export async function usdcBalanceOf(address: Address): Promise<string> {
  const bal = (await publicClient.readContract({
    address: USDC,
    abi: erc20Abi,
    functionName: "balanceOf",
    args: [address],
  })) as bigint;
  return formatUnits(bal, USDC_DECIMALS);
}
const BASE_SEPOLIA_HEX = "0x14a34"; // 84532
const PERIOD_DURATION = 60 * 60 * 24 * 30; // 30-day spending window
const GRANT_TTL_SECONDS = 60 * 60 * 24 * 180; // expiry well beyond the judging window

interface Eip1193 {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
}
function getEthereum(): Eip1193 | undefined {
  if (typeof window === "undefined") return undefined;
  return (window as unknown as { ethereum?: Eip1193 }).ethereum;
}

function makeErc7715Client(eth: Eip1193) {
  return createWalletClient({ chain: baseSepolia, transport: custom(eth) }).extend(erc7715ProviderActions());
}
type GuardianWalletClient = ReturnType<typeof makeErc7715Client>;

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
  owner: Address; // the connected MetaMask account (the spender)
  walletClient: GuardianWalletClient;
  smartAccountAddress: Address; // == owner; MetaMask upgrades it under the hood
}

export async function connectGuardian(): Promise<Connection> {
  const eth = getEthereum();
  if (!eth) throw new Error("MetaMask Flask not found — install MetaMask Flask 13.5+ to grant Advanced Permissions.");

  const accounts = (await eth.request({ method: "eth_requestAccounts" })) as string[];
  const owner = accounts?.[0] as Address | undefined;
  if (!owner) throw new Error("No account returned by MetaMask.");

  await ensureBaseSepolia(eth);
  return { owner, walletClient: makeErc7715Client(eth), smartAccountAddress: owner };
}

/** Rebuild the connection WITHOUT a popup if the wallet already authorized this site. */
export async function restoreConnection(): Promise<Connection | null> {
  const eth = getEthereum();
  if (!eth) return null;
  const accounts = (await eth.request({ method: "eth_accounts" })) as string[];
  const owner = accounts?.[0] as Address | undefined;
  if (!owner) return null;
  return { owner, walletClient: makeErc7715Client(eth), smartAccountAddress: owner };
}

export interface Grant {
  guardianSmartAccount: Address;
  owner: Address;
  delegate: Address;
  capUsdc: string;
  maxAmount: string; // atomic (6dp)
  delegationManager: Address;
  permissionContext: Hex; // the ERC-7715 context — what the relayer redeems
  signature: Hex; // = context (the signed artifact), shown for proof
  signedAt: number;
  dependencies?: { factory: Address; factoryData: Hex }[];
}

/**
 * Request an ERC-7715 `erc20-token-periodic` permission scoped to `capUsdc` USDC.
 * MetaMask Flask shows its native permission UI; the returned `context` is the
 * signed delegation the 1Shot relayer redeems.
 */
export async function grantUsdcDelegation(conn: Connection, capUsdc: string, payees: string[] = []): Promise<Grant> {
  const maxAmount = parseUnits(capUsdc, USDC_DECIMALS);
  const nowSec = Math.floor(Date.now() / 1000);
  // Include the relayer fee-collector alongside the approved merchants, else the
  // relayer's USDC fee transfer is rejected by the payee lock.
  const allPayees = payees.length ? Array.from(new Set([...payees, FEE_COLLECTOR])) : [];

  const granted = await conn.walletClient.requestExecutionPermissions([
    {
      chainId: baseSepolia.id,
      expiry: nowSec + GRANT_TTL_SECONDS,
      to: DELEGATE, // the 1Shot relayer target is the delegate/redeemer
      // On-chain recipient lock: the permission can ONLY pay these merchant
      // payout addresses (kit adds a `payee` rule). Omitted → any recipient.
      payee: allPayees.length ? (allPayees as Address[]) : undefined,
      permission: {
        type: "erc20-token-periodic",
        isAdjustmentAllowed: true,
        data: {
          tokenAddress: USDC,
          periodAmount: maxAmount,
          periodDuration: PERIOD_DURATION,
          justification: "Guardian ward spending budget",
        },
      },
    },
  ]);

  const p = granted?.[0];
  if (!p?.context) throw new Error("MetaMask returned no permission context.");

  return {
    guardianSmartAccount: (p.from ?? conn.owner) as Address,
    owner: conn.owner,
    delegate: DELEGATE,
    capUsdc,
    maxAmount: maxAmount.toString(),
    delegationManager: p.delegationManager as Address,
    permissionContext: p.context as Hex,
    signature: p.context as Hex,
    signedAt: Date.now(),
    dependencies: p.dependencies as { factory: Address; factoryData: Hex }[] | undefined,
  };
}

/** Persist the signed grant to the backend, linked to the ward it's for. Throws on failure. */
export async function persistGrant(grant: Grant, bounds: unknown, ward?: string): Promise<void> {
  try {
    localStorage.setItem("guardian.grant", JSON.stringify({ grant, bounds, ward }));
  } catch { /* ignore quota/SSR */ }
  if (!API_BASE) throw new Error("NEXT_PUBLIC_API_BASE is not set — cannot save the grant to the database.");
  const res = await fetch(`${API_BASE}/api/grant`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ grant, bounds, ward }),
  });
  if (!res.ok) {
    const msg = (await res.json().catch(() => ({}))).error ?? `HTTP ${res.status}`;
    throw new Error(`Failed to save grant: ${msg}`);
  }
}
