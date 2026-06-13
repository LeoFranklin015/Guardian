import { ONESHOT_RELAYER_URL } from '../chain/config.js';
import type { Address, Hex } from 'viem';

/**
 * Minimal JSON-RPC client for the 1Shot permissionless relayer (OpenRPC 1.0.0).
 * NOTE: despite the OpenRPC examples showing array-wrapped params, the live
 * relayer reads params BY NAME — getCapabilities wants an array of chainIds,
 * everything else wants the param object directly.
 */
async function rpc<T>(method: string, params: unknown): Promise<T> {
  const res = await fetch(ONESHOT_RELAYER_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  const json = (await res.json()) as { result?: T; error?: unknown };
  if (json.error) throw new Error(`${method} error: ${JSON.stringify(json.error)}`);
  return json.result as T;
}

// --- Wire types (match the relayer's OpenRPC schemas) ---
export interface RelayerCaveat {
  enforcer: Address;
  terms: Hex;
  args: Hex;
}
export interface RelayerDelegation {
  delegate: Address;
  delegator: Address;
  authority: Hex;
  caveats: RelayerCaveat[];
  salt: Hex | string;
  signature: Hex;
}
export interface RelayerExecution {
  target: Address;
  value: string; // hex, e.g. "0x0"
  data: Hex;
}
export interface AuthorizationListEntry {
  address: Address;
  chainId: string | number;
  nonce: string | number;
  r: Hex;
  s: Hex;
  yParity: number;
}
export interface DelegatedTransaction7710 {
  permissionContext: RelayerDelegation[];
  executions: RelayerExecution[];
}
export interface Send7710Params {
  chainId: string;
  transactions: DelegatedTransaction7710[];
  authorizationList?: AuthorizationListEntry[];
  context?: string;
  destinationUrl?: string;
  memo?: string;
}

export interface Capability {
  feeCollector: Address;
  targetAddress: Address;
  tokens: { address: Address; symbol: string; decimals: string }[];
}
export interface FeeData {
  chainId: string;
  token: { address: Address; decimals: number; symbol?: string };
  rate: number;
  minFee: string;
  expiry: number;
  gasPrice: string;
  feeCollector: Address;
  targetAddress?: Address;
  context?: string;
}
export interface Estimate7710Result {
  success: boolean;
  requiredPaymentAmount?: string;
  paymentTokenAddress?: string;
  context?: string;
  error?: string;
}

export const getCapabilities = (chainId: number | string) =>
  rpc<Record<string, Capability>>('relayer_getCapabilities', [String(chainId)]);

export const getFeeData = (chainId: number | string, token: Address) =>
  rpc<FeeData>('relayer_getFeeData', { chainId: String(chainId), token });

export const estimate7710 = (params: Send7710Params) =>
  rpc<Estimate7710Result>('relayer_estimate7710Transaction', params);

export const send7710 = (params: Send7710Params) =>
  rpc<Hex>('relayer_send7710Transaction', params);

export interface StatusResult {
  id: string;
  chainId: string;
  status: number; // 200 == Confirmed (+ receipt); >=400 == Rejected/Reverted; else non-terminal
  memo?: string;
  receipt?: { blockNumber?: string; blockHash?: string; transactionHash?: string; gasUsed?: string };
  error?: string;
}
export const getStatus = (taskId: string, logs = false) =>
  rpc<StatusResult>('relayer_getStatus', { id: taskId, logs });
