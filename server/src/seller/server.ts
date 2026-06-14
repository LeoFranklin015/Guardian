import express, { type Express } from 'express';
import cors from 'cors';
import { paymentMiddleware, x402ResourceServer } from '@x402/express';
import { x402ExactEvmErc7710ServerScheme } from '@metamask/x402';
import type { ListingStore } from '../marketplace/types.js';
import { OneShotFacilitatorClient } from './oneshotFacilitator.js';
import { CHAIN } from '../chain/config.js';

const NETWORK_ID: `${string}:${string}` = `eip155:${CHAIN.id}`; // eip155:84532

/**
 * Canonical x402 seller. Each listing is a 402-gated route advertising an
 * `exact` price paid via ERC-7710 (`assetTransferMethod: 'erc7710'`). The
 * official @x402/express middleware + MetaMask facilitator verify the buyer's
 * delegation payment and settle it on Base Sepolia, then the resource is served.
 */
/** Mount the x402 seller (storefront routes) onto an existing Express app. */
export function mountSeller(app: Express, store: ListingStore) {
  app.use(cors({ exposedHeaders: ['PAYMENT-REQUIRED', 'PAYMENT-RESPONSE'] }));

  const facilitatorClient = new OneShotFacilitatorClient();
  const listings = store.list();

  const routes: Record<string, unknown> = {};
  for (const l of listings) {
    routes[`GET /buy/${l.id}`] = {
      accepts: [
        {
          scheme: 'exact',
          price: `$${Number(l.priceUsdc).toFixed(2)}`,
          network: NETWORK_ID,
          payTo: l.payTo,
          extra: { assetTransferMethod: 'erc7710' },
        },
      ],
      description: `${l.sellerName}: ${l.name}`,
      mimeType: 'application/json',
    };
  }

  app.use(
    paymentMiddleware(
      routes as never,
      new x402ResourceServer(facilitatorClient as never).register(NETWORK_ID, new x402ExactEvmErc7710ServerScheme()),
    ),
  );

  // Resource handlers — only reached after the x402 payment clears.
  for (const l of listings) {
    app.get(`/buy/${l.id}`, (_req, res) => {
      res.json({ deliverable: l.deliverable, receipt: `Paid for ${l.name} from ${l.sellerName}` });
    });
  }
}

/** Standalone seller app (used by the marketplace e2e). */
export function createSellerApp(store: ListingStore) {
  const app = express();
  mountSeller(app, store);
  return app;
}
