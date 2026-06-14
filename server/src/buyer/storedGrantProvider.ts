import type { Hex } from 'viem';

/** A guardian's signed delegation, as persisted by the dashboard (POST /api/grant). */
export interface StoredGrant {
  delegationManager: string;
  permissionContext: string; // encodeDelegations([signed]) — what the relayer redeems
  guardianSmartAccount: string; // the delegator
}

/**
 * x402 delegation provider that reuses the guardian's ONE signed delegation
 * (from the dashboard grant) for every purchase — no per-purchase signing, no
 * agent key. The ERC20TransferAmount caveat accumulates across redemptions and
 * reverts once the guardian's cap is hit. Same payload shape as
 * createOneShotDelegationProvider, so the x402 client + 1Shot facilitator are unchanged.
 */
export function createStoredGrantProvider(grant: StoredGrant) {
  return async () => ({
    delegationManager: grant.delegationManager as Hex,
    permissionContext: grant.permissionContext as Hex,
    delegator: grant.guardianSmartAccount as Hex,
  });
}
