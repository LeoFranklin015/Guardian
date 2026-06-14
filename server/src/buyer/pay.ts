import type { MetaMaskSmartAccount } from '@metamask/smart-accounts-kit';
import { x402Erc7710Client } from '@metamask/x402';
import { createOneShotDelegationProvider } from './oneshotDelegationProvider.js';
import { createStoredGrantProvider, type StoredGrant } from './storedGrantProvider.js';
import { x402Client, x402HTTPClient } from '@x402/core/client';
import { wrapFetchWithPayment, decodePaymentResponseHeader } from '@x402/fetch';
import type { Listing } from '../marketplace/types.js';

/** Who funds the purchase: the guardian's stored grant (preferred) or a key-holding buyer account. */
export type Payer = { grant: StoredGrant } | { buyer: MetaMaskSmartAccount };

export interface PaidResult {
  deliverable: string;
  receipt: string;
  /** On-chain settlement from the facilitator (PAYMENT-RESPONSE): the real tx hash. */
  settlement?: { success?: boolean; transaction?: string; network?: string; payer?: string };
}

/**
 * Pay for a listing via the canonical x402 + ERC-7710 flow:
 * GET the gated route → 402 → the delegation provider mints a scoped delegation
 * the MetaMask facilitator can redeem → X-PAYMENT → facilitator settles on
 * Base Sepolia → 200 + resource. The buyer never signs a raw token transfer.
 */
export async function payForListing(
  baseUrl: string,
  listing: Listing,
  payer: Payer,
  qty = 1,
): Promise<PaidResult> {
  const delegationProvider = 'grant' in payer
    ? createStoredGrantProvider(payer.grant)
    : createOneShotDelegationProvider(payer.buyer);
  const erc7710Client = new x402Erc7710Client({
    delegationProvider: delegationProvider as never,
  });
  const coreClient = new x402Client().register('eip155:*', erc7710Client);
  const httpClient = new x402HTTPClient(coreClient);
  const fetchWithPayment = wrapFetchWithPayment(fetch, httpClient);

  const url = qty > 1 ? `${baseUrl}/buy/${listing.id}?qty=${qty}` : `${baseUrl}/buy/${listing.id}`;
  const res = await fetchWithPayment(url, { method: 'GET' });
  const body = (await res.json()) as PaidResult & { error?: string };
  if (!res.ok) {
    throw new Error(`x402 payment failed (${res.status}): ${body.error ?? JSON.stringify(body)}`);
  }

  let settlement: PaidResult['settlement'];
  const header = res.headers.get('PAYMENT-RESPONSE') ?? res.headers.get('payment-response');
  if (header) {
    try {
      settlement = decodePaymentResponseHeader(header) as PaidResult['settlement'];
    } catch {
      /* leave undefined */
    }
  }
  return { ...body, settlement };
}
