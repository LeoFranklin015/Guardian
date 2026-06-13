import type { Server } from 'node:http';
import { createMemoryListingStore } from '../marketplace/store.js';
import { createSellerApp } from '../seller/server.js';
import { OneShotFacilitatorClient } from '../seller/oneshotFacilitator.js';
import { getGuardianAccount } from '../chain/smartAccounts.js';
import { createOneShotDelegationProvider } from '../buyer/oneshotDelegationProvider.js';
import { x402Erc7710Client } from '@metamask/x402';

const store = createMemoryListingStore();
const item = store.create({
  sellerId: 'pharmacy-1', sellerName: 'Apollo', name: 'Refill', description: '',
  priceUsdc: '1', payTo: '0x70997970C51812dc3A010C7d01b50e0d17dc79C8', deliverable: 'V',
});
const app = createSellerApp(store);
const server: Server = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
const port = (server.address() as { port: number }).port;
const url = `http://127.0.0.1:${port}/buy/${item.id}`;

console.log('=== getSupported() (what our facilitator advertises) ===');
console.log(JSON.stringify(await new OneShotFacilitatorClient().getSupported(), null, 2));

const raw = await fetch(url);
const header = raw.headers.get('payment-required');
const requirements = header ? JSON.parse(Buffer.from(header, 'base64').toString('utf8')) : null;
console.log('\n=== decoded 402 requirements (does accepts[0].extra have facilitatorAddresses?) ===');
console.log(JSON.stringify(requirements?.accepts?.[0], null, 2));

const accept = requirements?.accepts?.[0];
const buyer = await getGuardianAccount();
const erc7710Client = new x402Erc7710Client({
  delegationProvider: createOneShotDelegationProvider(buyer) as never,
});

console.log('\n=== build payment payload ===');
let paymentPayload: unknown;
try {
  const result = await erc7710Client.createPaymentPayload(requirements.x402Version, accept);
  paymentPayload = { x402Version: result.x402Version, scheme: accept.scheme, network: accept.network, payload: result.payload };
  console.log('payload built. delegationManager:', (result.payload as { delegationManager?: string }).delegationManager);
} catch (e) {
  console.log('createPaymentPayload ERROR:', (e as Error).message);
}

if (paymentPayload) {
  const fac = new OneShotFacilitatorClient();
  console.log('\n=== our facilitator.verify ===');
  console.log(JSON.stringify(await fac.verify(paymentPayload as never, accept), null, 2));
  console.log('\n=== our facilitator.settle (real 1Shot relay) ===');
  console.log(JSON.stringify(await fac.settle(paymentPayload as never, accept), null, 2));
}

server.close();
process.exit(0);
