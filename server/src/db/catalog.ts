import { getDb } from './mongo.js';
import type { ListingInput, ListingStore } from '../marketplace/types.js';
import type { PurchaseBounds } from '../bounds/types.js';
import type { StoredGrant } from '../buyer/storedGrantProvider.js';

interface MerchantDoc { id: string; name: string; payTo: string }
interface ProductDoc { id: string; merchantId: string; name: string; description?: string; priceUsdc: string; deliverable?: string }

// Live catalog reload — keeps the in-memory store in sync with the dashboard's
// Mongo so merchants/products added after boot work with no restart. Cached for a
// few seconds (single-flight) so it isn't re-queried on every message/request.
const CATALOG_TTL_MS = 8000;
let catalogLoadedAt = 0;
let catalogInflight: Promise<void> | null = null;

export async function refreshCatalogInto(store: ListingStore, opts: { force?: boolean } = {}): Promise<void> {
  if (!opts.force && Date.now() - catalogLoadedAt < CATALOG_TTL_MS) return;
  if (catalogInflight) return catalogInflight;
  catalogInflight = (async () => {
    try {
      const items = await loadCatalogFromMongo();
      store.reset(items);
      catalogLoadedAt = Date.now();
    } catch (err) {
      console.warn('catalog refresh failed:', (err as Error).message);
    } finally {
      catalogInflight = null;
    }
  })();
  return catalogInflight;
}

/** Load the dashboard's catalog (merchants + products) as agent listings. */
export async function loadCatalogFromMongo(): Promise<ListingInput[]> {
  const db = await getDb();
  const [merchants, products] = await Promise.all([
    db.collection('merchants').find({}).toArray() as Promise<unknown[]>,
    db.collection('products').find({}).toArray() as Promise<unknown[]>,
  ]);
  const byId = new Map((merchants as unknown as MerchantDoc[]).map((m) => [m.id, m]));
  const out: ListingInput[] = [];
  for (const p of products as unknown as ProductDoc[]) {
    const m = byId.get(p.merchantId);
    if (!m?.payTo) continue; // skip products whose merchant has no payout
    out.push({
      sellerId: p.merchantId,
      sellerName: m.name,
      name: p.name,
      description: p.description ?? '',
      priceUsdc: String(p.priceUsdc),
      payTo: m.payTo,
      deliverable: p.deliverable ?? 'RECEIPT',
    });
  }
  return out;
}

const last10 = (s: string) => s.replace(/\D/g, '').slice(-10);

/**
 * Load the active grant FOR A SPECIFIC WARD (by their WhatsApp number): the bounds
 * the agent enforces off-chain AND the signed delegation it redeems on-chain.
 * Each ward has its own grant — never a shared/global one. Returns null if that
 * ward has no grant.
 */
export async function loadActiveGrant(
  wardWhatsapp?: string,
): Promise<{ bounds: PurchaseBounds; payer: StoredGrant; guardian: string; grantedAt?: number } | null> {
  const db = await getDb();
  const filter = wardWhatsapp ? { wardDigits: last10(wardWhatsapp) } : {};
  const docs = await db.collection('grants').find(filter).sort({ 'grant.signedAt': -1 }).limit(1).toArray();
  const latest = docs[0] as { grant?: Record<string, string>; bounds?: Record<string, unknown>; guardian?: string } | undefined;
  const g = latest?.grant;
  const b = latest?.bounds;
  if (!g?.permissionContext || !g?.delegationManager || !g?.guardianSmartAccount || !b) return null;

  const approved = Array.isArray(b.approvedMerchants) ? (b.approvedMerchants as { id: string }[]) : [];
  return {
    bounds: {
      capUsdc: String(b.capUsdc ?? '0'),
      perTxLimitUsdc: b.perTxLimitUsdc ? String(b.perTxLimitUsdc) : undefined,
      allowedSellers: approved.map((m) => m.id),
      expiresAt: Number(b.expiresAt ?? 0),
    },
    payer: {
      delegationManager: g.delegationManager,
      permissionContext: g.permissionContext,
      guardianSmartAccount: g.guardianSmartAccount,
    },
    guardian: (latest?.guardian ?? g.owner ?? '').toLowerCase(),
    // When this grant was signed — spend is counted from here (a re-grant resets the period).
    grantedAt: g.signedAt ? Number(g.signedAt) : undefined,
  };
}
