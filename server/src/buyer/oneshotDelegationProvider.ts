import { randomBytes } from 'node:crypto';
import { createDelegation, ScopeType, type MetaMaskSmartAccount } from '@metamask/smart-accounts-kit';
import { encodeDelegations } from '@metamask/smart-accounts-kit/utils';
import { parseUnits, type Address, type Hex } from 'viem';
import { USDC_DECIMALS } from '../chain/config.js';

interface X402Requirements {
  asset: string;
  amount: string; // atomic
  payTo: string;
  extra?: { facilitatorAddresses?: string[] };
}

/**
 * Custom x402 delegation provider for the 1Shot relayer.
 *
 * The stock `createx402DelegationProvider` only mints OPEN delegations
 * (delegate = ANY_BENEFICIARY), which the 1Shot relayer rejects — it requires
 * the delegate to be its target wallet. So we mint a CLOSED delegation:
 *   from = buyer, to = the 1Shot relayer target (from requirements),
 *   scope = ERC-20 transfer cap covering price + relayer fee.
 * Same payload shape the official x402Erc7710Client expects, so the canonical
 * x402 client + seller middleware are unchanged.
 */
export function createOneShotDelegationProvider(buyer: MetaMaskSmartAccount) {
  return async (requirements: X402Requirements) => {
    const target = requirements.extra?.facilitatorAddresses?.[0] as Address | undefined;
    if (!target) throw new Error('requirements.extra.facilitatorAddresses missing (relayer target)');

    // Cap covers the price + headroom for the relayer's USDC fee (both move via the delegation).
    const maxAmount = BigInt(requirements.amount) + parseUnits('1', USDC_DECIMALS);

    const delegation = createDelegation({
      environment: buyer.environment,
      from: buyer.address,
      to: target,
      // Fresh salt per payment → a fresh allowance counter (no cross-purchase
      // cumulative collisions in the ERC20TransferAmount enforcer).
      salt: `0x${randomBytes(32).toString('hex')}`,
      scope: { type: ScopeType.Erc20TransferAmount, tokenAddress: requirements.asset as Address, maxAmount },
    });
    const signature = await buyer.signDelegation({ delegation });
    const permissionContext = encodeDelegations([{ ...delegation, signature }]);

    return {
      delegationManager: buyer.environment.DelegationManager as Hex,
      permissionContext,
      delegator: buyer.address as Hex,
    };
  };
}
