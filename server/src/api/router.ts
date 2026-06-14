import express, { type Request, type Response, type NextFunction, type RequestHandler } from 'express';
import twilio from 'twilio';
import { getDb } from '../db/mongo.js';
import { sendWardIntro, type Ward } from './onboard.js';
import { checkWardJoinedViaTwilio } from './twilioJoin.js';
import { loadActiveGrant } from '../db/catalog.js';
import { payForListing } from '../buyer/pay.js';
import type { ListingStore } from '../marketplace/types.js';

const NO_ID = { projection: { _id: 0 } } as const;
const last10 = (s: string) => (s ?? '').replace(/\D/g, '').slice(-10); // per-ward key

/** Wrap an async handler so rejections become a JSON 500 instead of hanging. */
const h = (fn: (req: Request, res: Response) => Promise<unknown>): RequestHandler =>
  (req, res, next) => { fn(req, res).catch(next); };

/** Deps the router needs to EXECUTE a guardian-approved purchase (override). */
export interface ApiRouterDeps {
  store?: ListingStore; // the agent's live catalog
  baseUrl?: string; // where the x402 storefront is reachable (the agent's own server)
}

/**
 * REST API backing the dashboard. Mongo-backed. The dashboard reads/writes here;
 * with `deps`, the guardian can also approve a refused/flagged purchase → execute it.
 */
export function createApiRouter(deps: ApiRouterDeps = {}) {
  const r = express.Router();
  r.use(express.json());

  // Ensure the DB is reachable before handling any route. No seeding — the database
  // starts empty and is populated entirely through the dashboard (zero dummy data).
  r.use((_req, _res, next) => {
    getDb().then(() => next()).catch(next);
  });

  // ── Merchants ───────────────────────────────────────────────────────────────
  r.get('/merchants', h(async (_req, res) => {
    const db = await getDb();
    res.json(await db.collection('merchants').find({}, NO_ID).toArray());
  }));

  r.post('/merchants', h(async (req, res) => {
    const { name, category, payTo } = req.body ?? {};
    if (!name || !payTo) { res.status(400).json({ error: 'name and payTo are required' }); return; }
    const db = await getDb();
    const id = `mer_${(await db.collection('merchants').countDocuments()) + 1}`;
    const merchant = { id, name, category: category || 'Merchant', payTo, approved: false };
    await db.collection('merchants').insertOne({ ...merchant });
    res.status(201).json(merchant);
  }));

  r.post('/merchants/:id/approve', h(async (req, res) => {
    const approved = Boolean(req.body?.approved ?? true);
    const db = await getDb();
    await db.collection('merchants').updateOne({ id: req.params.id }, { $set: { approved } });
    res.json({ id: req.params.id, approved });
  }));

  // ── Products ────────────────────────────────────────────────────────────────
  r.get('/products', h(async (req, res) => {
    const db = await getDb();
    const filter = req.query.merchantId ? { merchantId: String(req.query.merchantId) } : {};
    res.json(await db.collection('products').find(filter, NO_ID).toArray());
  }));

  r.post('/products', h(async (req, res) => {
    const { merchantId, name, priceUsdc, deliverable, description } = req.body ?? {};
    if (!merchantId || !name || !priceUsdc) { res.status(400).json({ error: 'merchantId, name and priceUsdc are required' }); return; }
    const db = await getDb();
    const id = `lst_${(await db.collection('products').countDocuments()) + 1}`;
    const product = { id, merchantId, name, description: description ?? '', priceUsdc, deliverable: deliverable || 'RECEIPT' };
    await db.collection('products').insertOne({ ...product });
    res.status(201).json(product);
  }));

  // Read the `?guardian=` query → lowercased EOA used to scope rows to one guardian.
  const gq = (req: Request) => (req.query.guardian ? String(req.query.guardian).toLowerCase() : '');

  // ── Grant (per ward + per guardian) ───────────────────────────────────────────
  r.get('/grant', h(async (req, res) => {
    const db = await getDb();
    const wa = req.query.whatsapp ? String(req.query.whatsapp) : '';
    const filter: Record<string, string> = {};
    if (wa) filter.wardDigits = last10(wa);
    if (gq(req)) filter.guardian = gq(req);
    const [latest] = await db.collection('grants').find(filter, NO_ID).sort({ 'grant.signedAt': -1 }).limit(1).toArray();
    res.json(latest ?? null);
  }));

  r.post('/grant', h(async (req, res) => {
    const { grant, bounds, ward } = req.body ?? {};
    if (!grant?.permissionContext || !grant?.guardianSmartAccount) {
      res.status(400).json({ error: 'grant.permissionContext and grant.guardianSmartAccount are required' });
      return;
    }
    const db = await getDb();
    const wardDigits = ward ? last10(String(ward)) : undefined; // links the grant to this ward
    const guardian = (grant.owner ? String(grant.owner) : '').toLowerCase(); // links it to the guardian
    await db.collection('grants').insertOne({ grant, bounds, ward: ward ?? null, wardDigits, guardian, ingestedAt: new Date() });
    const approvedIds: string[] = Array.isArray(bounds?.approvedMerchants) ? bounds.approvedMerchants.map((m: { id: string }) => m.id) : [];
    await db.collection('merchants').updateMany({}, [{ $set: { approved: { $in: ['$id', approvedIds] } } }]);
    res.status(201).json({ ok: true, guardianSmartAccount: grant.guardianSmartAccount, ward: ward ?? null });
  }));

  // ── Wards (keyed by number, owned by a guardian — only visible to that guardian) ─
  r.get('/wards', h(async (req, res) => {
    const db = await getDb();
    const filter = gq(req) ? { guardian: gq(req) } : {};
    res.json(await db.collection('ward').find(filter, NO_ID).sort({ setupAt: -1 }).toArray());
  }));

  // ?guardian= (+ optional ?whatsapp=) → that guardian's ward; else most-recent for the guardian.
  r.get('/ward', h(async (req, res) => {
    const db = await getDb();
    const wa = req.query.whatsapp ? String(req.query.whatsapp) : '';
    const filter: Record<string, string> = {};
    if (wa) filter.digits = last10(wa);
    if (gq(req)) filter.guardian = gq(req);
    const ward = wa
      ? await db.collection('ward').findOne(filter, NO_ID)
      : (await db.collection('ward').find(filter, NO_ID).sort({ setupAt: -1 }).limit(1).toArray())[0] ?? null;
    res.json(ward ?? null);
  }));

  // Poll Twilio's Messages API to catch a sandbox join the webhook never receives.
  r.get('/ward/check-join', h(async (req, res) => {
    res.json(await checkWardJoinedViaTwilio(req.query.whatsapp ? String(req.query.whatsapp) : undefined, gq(req) || undefined));
  }));

  r.post('/ward', h(async (req, res) => {
    const { name, whatsapp, guardian } = req.body ?? {};
    if (!whatsapp) { res.status(400).json({ error: 'whatsapp number is required' }); return; }
    const digits = last10(String(whatsapp));
    const set: Record<string, string> = { name: name ?? '', whatsapp, digits, setupAt: new Date().toISOString() };
    if (guardian) set.guardian = String(guardian).toLowerCase(); // ownership
    const db = await getDb();
    // Upsert by number → one doc per ward. setupAt resets the join watch; clear joinedAt.
    await db.collection('ward').updateOne({ digits }, { $set: set, $unset: { joinedAt: '' } }, { upsert: true });
    res.json({ name: name ?? '', whatsapp });
  }));

  // Mark a ward joined (set on first inbound by the agent; also callable for testing).
  r.post('/ward/joined', h(async (req, res) => {
    const db = await getDb();
    const wa = req.body?.whatsapp ?? req.query.whatsapp;
    const filter: Record<string, string> = {};
    if (wa) filter.digits = last10(String(wa));
    if (gq(req)) filter.guardian = gq(req);
    const ward = wa
      ? await db.collection('ward').findOne(filter, NO_ID)
      : (await db.collection('ward').find(filter, NO_ID).sort({ setupAt: -1 }).limit(1).toArray())[0];
    if (!ward?.whatsapp) { res.status(400).json({ error: 'No ward set up.' }); return; }
    const joinedAt = ward.joinedAt ?? new Date().toISOString();
    await db.collection('ward').updateOne({ digits: ward.digits }, { $set: { joinedAt } });
    res.json({ ...ward, joinedAt });
  }));

  // Send (or re-send) the WhatsApp intro. Persists the ward if name/number provided.
  r.post('/ward/onboard', h(async (req, res) => {
    const db = await getDb();
    let ward: Ward | null;
    if (req.body?.whatsapp) {
      const digits = last10(String(req.body.whatsapp));
      ward = { name: req.body.name ?? '', whatsapp: req.body.whatsapp };
      await db.collection('ward').updateOne({ digits }, { $set: { ...ward, digits } }, { upsert: true });
    } else {
      ward = ((await db.collection('ward').find({}, NO_ID).sort({ setupAt: -1 }).limit(1).toArray())[0] ?? null) as unknown as Ward | null;
    }
    if (!ward?.whatsapp) { res.status(400).json({ error: 'No ward set up — provide a WhatsApp number first.' }); return; }
    try {
      const sid = await sendWardIntro(ward);
      res.json({ ok: true, sid, ward });
    } catch (e) {
      // Twilio sandbox requires the ward to have joined first — surface the real reason.
      res.status(502).json({ error: (e as Error).message });
    }
  }));

  // ── Activity / alerts (guardian-scoped) + sales (seller view, global) ─────────
  r.get('/activity', h(async (req, res) => {
    const db = await getDb();
    const filter = gq(req) ? { guardian: gq(req) } : {};
    res.json(await db.collection('activity').find(filter, NO_ID).sort({ at: -1 }).toArray());
  }));

  // Sales is the seller's view (not guardian-scoped) — the seller page filters by merchant.
  r.get('/sales', h(async (_req, res) => {
    const db = await getDb();
    res.json(await db.collection('activity').find({ kind: 'purchase' }, NO_ID).sort({ at: -1 }).toArray());
  }));

  r.get('/alerts', h(async (req, res) => {
    const db = await getDb();
    const filter = gq(req) ? { guardian: gq(req) } : {};
    res.json(await db.collection('alerts').find(filter, NO_ID).sort({ at: -1 }).toArray());
  }));

  r.post('/alerts/:id/resolve', h(async (req, res) => {
    const status = req.body?.status === 'approved' ? 'approved' : 'denied';
    const db = await getDb();
    await db.collection('alerts').updateOne({ id: req.params.id }, { $set: { status } });
    res.json({ id: req.params.id, status });
  }));

  // Guardian APPROVES a refused/flagged purchase → execute it (one-time override of the
  // off-chain policy; the on-chain cap still applies via the delegation).
  r.post('/alerts/:id/approve', h(async (req, res) => {
    const db = await getDb();
    const alert = await db.collection('alerts').findOne({ id: req.params.id });
    if (!alert) { res.status(404).json({ error: 'alert not found' }); return; }
    if (!alert.listingId || !alert.ward || !deps.store || !deps.baseUrl) {
      res.status(400).json({ error: 'this alert is not executable' });
      return;
    }
    const active = await loadActiveGrant(String(alert.ward));
    if (!active) { res.status(400).json({ error: 'no active grant for this ward' }); return; }
    const listing = deps.store.get(String(alert.listingId));
    if (!listing) { res.status(400).json({ error: 'item no longer available' }); return; }

    const qty = Math.max(1, Number(alert.qty) || 1);
    try {
      const paid = await payForListing(deps.baseUrl, listing, { grant: active.payer }, qty);
      const txHash = paid.settlement?.transaction;
      await db.collection('alerts').updateOne({ id: req.params.id }, { $set: { status: 'approved' } });
      await db.collection('activity').insertOne({
        id: `a_${Date.now()}`, at: new Date().toISOString(), kind: 'purchase',
        title: listing.name, detail: `${listing.sellerName} · approved by guardian${qty > 1 ? ` (×${qty})` : ''}`,
        amountUsdc: (Number(listing.priceUsdc) * qty).toFixed(2), txHash, guardian: alert.guardian, ward: alert.ward,
      });
      // Notify the ward that their guardian approved it.
      const sid = process.env.TWILIO_ACCOUNT_SID, token = process.env.TWILIO_AUTH_TOKEN, from = process.env.TWILIO_WHATSAPP_FROM;
      if (sid && token && from) {
        try { await twilio(sid, token).messages.create({ to: `whatsapp:${String(alert.ward).replace('whatsapp:', '')}`, from, body: `✅ Your guardian approved it — paid for ${listing.name}.` }); } catch { /* best-effort */ }
      }
      res.json({ ok: true, txHash });
    } catch (e) {
      const m = (e as Error).message;
      const overCap = /exceeded|transfer-amount|allowance/i.test(m);
      const lowFunds = /exceeds balance|insufficient/i.test(m);
      res.status(502).json({
        error: overCap
          ? "Over the on-chain spending cap — re-grant with a higher cap to approve this."
          : lowFunds
            ? "The funding account is low on USDC — top it up to approve this."
            : m,
      });
    }
  }));

  // JSON error handler for this router.
  r.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[api] error', err.message);
    res.status(500).json({ error: err.message });
  });

  return r;
}
