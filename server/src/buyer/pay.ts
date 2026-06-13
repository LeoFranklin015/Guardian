import type { MetaMaskSmartAccount } from '@metamask/smart-accounts-kit';
import { x402Erc7710Client } from '@metamask/x402';
import { createOneShotDelegationProvider } from './oneshotDelegationProvider.js';
import { x402Client, x402HTTPClient } from '@x402/core/client';
import { wrapFetchWithPayment, decodePaymentResponseHeader } from '@x402/fetch';
import type { Listing } from '../marketplace/types.js';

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
  buyer: MetaMaskSmartAccount,
): Promise<PaidResult> {
  const erc7710Client = new x402Erc7710Client({
    delegationProvider: createOneShotDelegationProvider(buyer) as never,
  });
  const coreClient = new x402Client().register('eip155:*', erc7710Client);
  const httpClient = new x402HTTPClient(coreClient);
  const fetchWithPayment = wrapFetchWithPayment(fetch, httpClient);

  const res = await fetchWithPayment(`${baseUrl}/buy/${listing.id}`, { method: 'GET' });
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
