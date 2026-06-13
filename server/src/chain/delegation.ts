import { encodeFunctionData, erc20Abi, parseEventLogs, type Address, type Hex } from 'viem';
import { entryPoint07Abi } from 'viem/account-abstraction';
import {
  createDelegation,
  createExecution,
  ScopeType,
  ExecutionMode,
  contracts,
  type Delegation,
  type MetaMaskSmartAccount,
} from '@metamask/smart-accounts-kit';
import { publicClient, makeBundlerClient } from './clients.js';
import { USDC_BASE_SEPOLIA } from './config.js';

export type SignedDelegation = Delegation; // includes `signature`

/** Read an ERC-20 balance (USDC by default). */
export function usdcBalance(account: Address): Promise<bigint> {
  return publicClient.readContract({
    address: USDC_BASE_SEPOLIA,
    abi: erc20Abi,
    functionName: 'balanceOf',
    args: [account],
  });
}

/** Guardian grants the agent a scoped delegation: transfer up to `maxAmount` USDC. */
export async function grantUsdcDelegation(
  guardian: MetaMaskSmartAccount,
  delegateAddress: Address,
  maxAmount: bigint,
): Promise<SignedDelegation> {
  const delegation = createDelegation({
    environment: guardian.environment,
    from: guardian.address,
    to: delegateAddress,
    scope: { type: ScopeType.Erc20TransferAmount, tokenAddress: USDC_BASE_SEPOLIA, maxAmount },
  });
  const signature = await guardian.signDelegation({ delegation });
  return { ...delegation, signature };
}

/**
 * Agent redeems the delegation to move `amount` USDC from the guardian to
 * `recipient`. Submitted as a sponsored ERC-4337 userOp through Pimlico.
 * Returns the userOp hash. Reverts (rejected by the caveat enforcer) if the
 * amount exceeds the delegation's cap — that's the bound we rely on.
 */
export async function redeemUsdcTransfer(
  agent: MetaMaskSmartAccount,
  signedDelegation: SignedDelegation,
  recipient: Address,
  amount: bigint,
): Promise<Hex> {
  const transferCallData = encodeFunctionData({
    abi: erc20Abi,
    functionName: 'transfer',
    args: [recipient, amount],
  });

  const execution = createExecution({
    target: USDC_BASE_SEPOLIA,
    value: 0n,
    callData: transferCallData,
  });

  const redeemCalldata = contracts.DelegationManager.encode.redeemDelegations({
    delegations: [[signedDelegation]],
    modes: [ExecutionMode.SingleDefault],
    executions: [[execution]],
  });

  const bundler = makeBundlerClient(agent);
  const hash = await bundler.sendUserOperation({
    account: agent,
    calls: [{ to: agent.environment.DelegationManager, data: redeemCalldata }],
  });
  const receipt = await bundler.waitForUserOperationReceipt({ hash });
  if (!receipt.success) {
    throw new Error(
      `Redemption userOp reverted on-chain. tx=${receipt.receipt.transactionHash} ` +
        `reason=${extractRevertReason(receipt.logs)}`,
    );
  }
  return receipt.receipt.transactionHash;
}

/** Pull the EntryPoint's UserOperationRevertReason bytes out of a userOp's logs. */
function extractRevertReason(logs: readonly unknown[]): string {
  try {
    const parsed = parseEventLogs({
      abi: entryPoint07Abi,
      eventName: 'UserOperationRevertReason',
      logs: logs as never,
    });
    const reason = (parsed[0]?.args as { revertReason?: Hex } | undefined)?.revertReason;
    return reason ?? 'no revert data';
  } catch {
    return 'undecodable';
  }
}

/** Deploy a smart account if it isn't on-chain yet (via a sponsored no-op userOp). */
export async function ensureDeployed(account: MetaMaskSmartAccount): Promise<void> {
  let code = await publicClient.getCode({ address: account.address });
  if (code && code !== '0x') return;
  const bundler = makeBundlerClient(account);
  const hash = await bundler.sendUserOperation({
    account,
    calls: [{ to: account.address, value: 0n, data: '0x' }],
  });
  await bundler.waitForUserOperationReceipt({ hash });
  // Deployment runs during validation (initCode) even if the no-op call reverts,
  // so confirm by re-reading the code rather than trusting the userOp's success.
  code = await publicClient.getCode({ address: account.address });
  if (!code || code === '0x') {
    throw new Error(`Failed to deploy smart account ${account.address}`);
  }
}
