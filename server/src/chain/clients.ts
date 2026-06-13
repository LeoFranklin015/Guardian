import { createPublicClient, http } from 'viem';
import { createBundlerClient, type SmartAccount } from 'viem/account-abstraction';
import { CHAIN, RPC_URL } from './config.js';

export const publicClient = createPublicClient({ chain: CHAIN, transport: http(RPC_URL) });

/** Pimlico v2 endpoint serves BOTH the ERC-4337 bundler and the paymaster. */
function pimlicoUrl(): string {
  const key = process.env.PIMLICO_API_KEY;
  if (!key) throw new Error('PIMLICO_API_KEY is not set (get a free key at dashboard.pimlico.io).');
  return `https://api.pimlico.io/v2/base-sepolia/rpc?apikey=${key}`;
}

/**
 * Bundler client bound to a smart account, using Pimlico as bundler + paymaster.
 * `paymaster: true` routes pm_* calls to the same Pimlico transport. Sponsorship
 * needs a (free, testnet) sponsorship policy id passed via paymasterContext.
 */
export function makeBundlerClient(account: SmartAccount) {
  const url = pimlicoUrl();
  const policyId = process.env.PIMLICO_SPONSORSHIP_POLICY_ID;

  return createBundlerClient({
    account,
    client: publicClient,
    transport: http(url),
    paymaster: true,
    paymasterContext: policyId ? { sponsorshipPolicyId: policyId } : undefined,
    userOperation: {
      // Pimlico requires its own gas-price oracle rather than eth_maxPriorityFeePerGas.
      estimateFeesPerGas: async ({ bundlerClient }) => {
        const gp = (await bundlerClient.request({
          // @ts-expect-error pimlico-specific method
          method: 'pimlico_getUserOperationGasPrice',
          params: [],
        })) as { fast: { maxFeePerGas: `0x${string}`; maxPriorityFeePerGas: `0x${string}` } };
        return {
          maxFeePerGas: BigInt(gp.fast.maxFeePerGas),
          maxPriorityFeePerGas: BigInt(gp.fast.maxPriorityFeePerGas),
        };
      },
    },
  });
}
