import express, { type Express } from 'express';
import cors from 'cors';
import { paymentMiddleware, x402ResourceServer } from '@x402/express';
import { x402ExactEvmErc7710ServerScheme } from '@metamask/x402';
import type { ListingStore } from '../marketplace/types.js';
import { OneShotFacilitatorClient } from './oneshotFacilitator.js';
import { refreshCatalogInto } from '../db/catalog.js';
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

  // SINGLE dynamic route. Instead of one static route per listing (built at boot),
  // `GET /buy/:id` resolves price + payTo from the LIVE catalog per request — so
  // merchants/products added in the dashboard work with no restart. x402's
  // parseRoutePattern turns `:id` into a path matcher; price/payTo are DynamicPrice
  // / DynamicPayTo functions that look the listing up by id (×qty for the price).
  type Ctx = { path?: string; adapter?: { getQueryParam?: (n: string) => string | string[] | undefined } };
  const idFromPath = (p?: string) => ((p ?? '').split('?')[0] ?? '').split('/').filter(Boolean).pop() ?? '';
  const qtyFrom = (ctx: Ctx) => {
    const raw = ctx?.adapter?.getQueryParam?.('qty');
    return Math.max(1, Math.floor(Number(Array.isArray(raw) ? raw[0] : raw) || 1));
  };
  const lookup = async (ctx: Ctx) => {
    await refreshCatalogInto(store);
    return store.get(idFromPath(ctx?.path));
  };

  const routes = {
    'GET /buy/:id': {
      accepts: [
        {
          scheme: 'exact',
          network: NETWORK_ID,
          price: async (ctx: Ctx) => {
            const l = await lookup(ctx);
            if (!l) throw new Error('unknown listing');
            return `$${(Number(l.priceUsdc) * qtyFrom(ctx)).toFixed(2)}`;
          },
          payTo: async (ctx: Ctx) => {
            const l = await lookup(ctx);
            if (!l) throw new Error('unknown listing');
            return l.payTo;
          },
          extra: { assetTransferMethod: 'erc7710' },
        },
      ],
      mimeType: 'application/json',
    },
  };

  app.use(
    paymentMiddleware(
      routes as never,
      new x402ResourceServer(facilitatorClient as never).register(NETWORK_ID, new x402ExactEvmErc7710ServerScheme()),
    ),
  );

  // Resource handler — only reached after the x402 payment clears. Looks up the
  // (live) listing by id and returns its deliverable.
  app.get('/buy/:id', async (req, res) => {
    await refreshCatalogInto(store);
    const l = store.get(req.params.id);
    if (!l) {
      res.status(404).json({ error: 'unknown listing' });
      return;
    }
    res.json({ deliverable: l.deliverable, receipt: `Paid for ${l.name} from ${l.sellerName}` });
  });
}

/** Standalone seller app (used by the marketplace e2e). */
export function createSellerApp(store: ListingStore) {
  const app = express();
  mountSeller(app, store);
  return app;
}
