import { encodeFunctionData, erc20Abi, parseUnits, parseAbiItem, type Address, type Hex } from 'viem';
import { decodeDelegations } from '@metamask/smart-accounts-kit/utils';
import { publicClient } from '../chain/clients.js';
import {
  getCapabilities,
  estimate7710,
  send7710,
  getStatus,
  type RelayerDelegation,
  type RelayerExecution,
} from '../oneshot/relayer.js';
import { CHAIN, USDC_BASE_SEPOLIA, USDC_DECIMALS } from '../chain/config.js';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const NETWORK: Network = `eip155:${CHAIN.id}`;
type Network = `${string}:${string}`;
const TRANSFER_EVT = parseAbiItem('event Transfer(address indexed from, address indexed to, uint256 value)');

const usdcTransfer = (to: Address, amount: bigint): RelayerExecution => ({
  target: USDC_BASE_SEPOLIA,
  value: '0x0',
  data: encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [to, amount] }),
});

/**
 * A custom x402 FacilitatorClient whose settle() redeems the buyer's ERC-7710
 * delegation through the 1Shot PERMISSIONLESS RELAYER (gas paid in USDC). It
 * advertises the 1Shot relayer target as the redeemer in getSupported(), so the
 * buyer's createx402DelegationProvider mints a delegation 1Shot can redeem.
 * Net: real x402 + real 7710 + real 1Shot, all in one flow.
 */
export class OneShotFacilitatorClient {
  async getSupported() {
    const caps = await getCapabilities(CHAIN.id);
    const cap = caps[String(CHAIN.id)];
    if (!cap) throw new Error(`1Shot relayer has no capabilities for chain ${CHAIN.id}`);
    return {
      kinds: [
        {
          x402Version: 2,
          scheme: 'exact',
          network: NETWORK,
          extra: { assetTransferMethod: 'erc7710', facilitatorAddresses: [cap.targetAddress] },
        },
      ],
      extensions: [],
      signers: {},
    };
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async verify(paymentPayload: any, _paymentRequirements: any) {
    const delegator = paymentPayload?.payload?.delegator ?? paymentPayload?.delegator;
    if (!delegator) return { isValid: false, invalidReason: 'missing_delegator', invalidMessage: 'no delegator in payload' };
    return { isValid: true, payer: delegator };
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async settle(paymentPayload: any, paymentRequirements: any) {
    const payer = (paymentPayload?.payload?.delegator ?? paymentPayload?.delegator) as Address;
    const fail = (reason: string, message?: string) => {
      console.error(`[1shot-facilitator] settle failed: ${reason} ${message ?? ''}`);
      return { success: false, errorReason: reason, errorMessage: message, payer, transaction: '', network: NETWORK };
    };
    try {
      const caps = await getCapabilities(CHAIN.id);
      const cap = caps[String(CHAIN.id)];
      if (!cap) return fail('unsupported_chain');

      const permissionHex = paymentPayload.payload.permissionContext as Hex;
      const decoded = decodeDelegations(permissionHex);
      const permissionContext: RelayerDelegation[] = decoded.map((d) => ({
        delegate: d.delegate, delegator: d.delegator, authority: d.authority,
        caveats: d.caveats.map((c) => ({ enforcer: c.enforcer, terms: c.terms, args: c.args })),
        salt: d.salt, signature: d.signature,
      }));

      const payTo = paymentRequirements.payTo as Address;
      const amount = BigInt(paymentRequirements.amount); // atomic USDC

      const est = await estimate7710({
        chainId: String(CHAIN.id),
        transactions: [{ permissionContext, executions: [usdcTransfer(payTo, amount), usdcTransfer(cap.feeCollector as Address, parseUnits('1', USDC_DECIMALS))] }],
      });
      if (!est.success || !est.requiredPaymentAmount || !est.context) return fail('estimate_failed', est.error);
      const fee = BigInt(est.requiredPaymentAmount);

      const taskId = await send7710({
        chainId: String(CHAIN.id),
        transactions: [{ permissionContext, executions: [usdcTransfer(payTo, amount), usdcTransfer(cap.feeCollector as Address, fee)] }],
        context: est.context,
        memo: 'gwa-x402-1shot',
      });

      for (let i = 0; i < 40; i++) {
        await sleep(3000);
        const st = await getStatus(taskId);
        if (st.receipt?.blockNumber || st.status >= 400) {
          if (st.status !== 200 || !st.receipt?.blockNumber) return fail('relay_failed', `status ${st.status}`);
          // Resolve the actual tx hash from the settled block (USDC Transfer to payTo).
          const block = BigInt(st.receipt.blockNumber);
          const logs = await publicClient.getLogs({ address: USDC_BASE_SEPOLIA, event: TRANSFER_EVT, args: { to: payTo }, fromBlock: block, toBlock: block });
          const txHash = logs[0]?.transactionHash ?? '';
          console.error(`[1shot-facilitator] settled via 1Shot relayer: ${txHash}`);
          return { success: true, payer, transaction: txHash, network: NETWORK };
        }
      }
      return fail('timeout');
    } catch (err) {
      return fail('settle_threw', (err as Error).message);
    }
  }
}
