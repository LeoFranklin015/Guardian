import { encodeFunctionData, erc20Abi, parseUnits, formatUnits, type Address } from 'viem';
import {
  getCapabilities,
  estimate7710,
  send7710,
  getStatus,
  type RelayerDelegation,
  type RelayerExecution,
} from './relayer.js';
import { CHAIN, USDC_BASE_SEPOLIA, USDC_DECIMALS } from '../chain/config.js';
import type { SignedDelegation } from '../chain/delegation.js';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface SettleResult {
  confirmed: boolean;
  taskId: string;
  status: number;
  blockNumber?: string;
}

const usdcTransfer = (to: Address, amount: bigint): RelayerExecution => ({
  target: USDC_BASE_SEPOLIA,
  value: '0x0',
  data: encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [to, amount] }),
});

function toRelayerDelegation(d: SignedDelegation): RelayerDelegation {
  return {
    delegate: d.delegate,
    delegator: d.delegator,
    authority: d.authority,
    caveats: d.caveats.map((c) => ({ enforcer: c.enforcer, terms: c.terms, args: c.args })),
    salt: d.salt,
    signature: d.signature,
  };
}

/**
 * Settle a USDC payment of `amountUsdc` to `payTo`, drawn from the buyer's
 * delegation, relayed through 1Shot on Base Sepolia (gas paid in USDC). The
 * delegation's delegate must be the 1Shot relayer target. Returns once the
 * relay reaches a terminal status. This is the seller's "facilitator".
 */
export async function settleViaOneShot(
  delegation: SignedDelegation,
  payTo: Address,
  amountUsdc: string,
): Promise<SettleResult> {
  const caps = await getCapabilities(CHAIN.id);
  const cap = caps[String(CHAIN.id)];
  if (!cap) throw new Error(`1Shot relayer has no capabilities for chain ${CHAIN.id}`);

  const permissionContext = [toRelayerDelegation(delegation)];
  const amount = parseUnits(amountUsdc, USDC_DECIMALS);
  const feeCollector = cap.feeCollector;

  // Estimate (generous fee placeholder) → exact requiredPaymentAmount + signed context.
  const est = await estimate7710({
    chainId: String(CHAIN.id),
    transactions: [
      { permissionContext, executions: [usdcTransfer(payTo, amount), usdcTransfer(feeCollector, parseUnits('1', USDC_DECIMALS))] },
    ],
  });
  if (!est.success || !est.requiredPaymentAmount || !est.context) {
    throw new Error(`relayer rejected payment: ${est.error ?? JSON.stringify(est)}`);
  }
  const fee = BigInt(est.requiredPaymentAmount);

  const taskId = await send7710({
    chainId: String(CHAIN.id),
    transactions: [
      { permissionContext, executions: [usdcTransfer(payTo, amount), usdcTransfer(feeCollector, fee)] },
    ],
    context: est.context,
    memo: 'gwa-x402-settle',
  });

  for (let i = 0; i < 40; i++) {
    await sleep(3000);
    const st = await getStatus(taskId);
    if (st.receipt?.blockNumber || st.status >= 400) {
      return {
        confirmed: st.status === 200 && Boolean(st.receipt?.blockNumber),
        taskId,
        status: st.status,
        blockNumber: st.receipt?.blockNumber,
      };
    }
  }
  return { confirmed: false, taskId, status: 0 };
}

export const settleFeeNote = (fee: bigint) => `relayer fee ${formatUnits(fee, USDC_DECIMALS)} USDC`;
