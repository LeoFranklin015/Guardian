import express, { type Request, type Response, type NextFunction, type RequestHandler } from 'express';
import { getDb } from '../db/mongo.js';
import { sendWardIntro, type Ward } from './onboard.js';
import { checkWardJoinedViaTwilio } from './twilioJoin.js';

const NO_ID = { projection: { _id: 0 } } as const;

/** Wrap an async handler so rejections become a JSON 500 instead of hanging. */
const h = (fn: (req: Request, res: Response) => Promise<unknown>): RequestHandler =>
  (req, res, next) => { fn(req, res).catch(next); };

/**
 * REST API backing the dashboard. Mongo-backed; seeds demo data into empty
 * collections on first request. The dashboard reads/writes here; the agent's
 * on-chain purchase flow stays on its own proven path.
 */
export function createApiRouter() {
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

  // ── Grant (the guardian's signed delegation + bounds) ─────────────────────────
  r.get('/grant', h(async (_req, res) => {
    const db = await getDb();
    const [latest] = await db.collection('grants').find({}, NO_ID).sort({ 'grant.signedAt': -1 }).limit(1).toArray();
    res.json(latest ?? null);
  }));

  r.post('/grant', h(async (req, res) => {
    const { grant, bounds } = req.body ?? {};
    if (!grant?.permissionContext || !grant?.guardianSmartAccount) {
      res.status(400).json({ error: 'grant.permissionContext and grant.guardianSmartAccount are required' });
      return;
    }
    const db = await getDb();
    await db.collection('grants').insertOne({ grant, bounds, ingestedAt: new Date() });
    // Sync merchant approvals from the granted bounds.
    const approvedIds: string[] = Array.isArray(bounds?.approvedMerchants) ? bounds.approvedMerchants.map((m: { id: string }) => m.id) : [];
    await db.collection('merchants').updateMany({}, [{ $set: { approved: { $in: ['$id', approvedIds] } } }]);
    res.status(201).json({ ok: true, guardianSmartAccount: grant.guardianSmartAccount });
  }));

  // ── Ward (WhatsApp onboarding) ────────────────────────────────────────────────
  r.get('/ward', h(async (_req, res) => {
    const db = await getDb();
    res.json(await db.collection('ward').findOne({}, NO_ID));
  }));

  // Poll Twilio's Messages API to catch a sandbox join the webhook never receives.
  r.get('/ward/check-join', h(async (_req, res) => {
    res.json(await checkWardJoinedViaTwilio());
  }));

  r.post('/ward', h(async (req, res) => {
    const { name, whatsapp } = req.body ?? {};
    if (!whatsapp) { res.status(400).json({ error: 'whatsapp number is required' }); return; }
    const ward: Ward = { name: name ?? '', whatsapp };
    const db = await getDb();
    // Stamp setupAt + clear any prior join, so only messages sent AFTER this
    // setup count as a join (a stale "join" from earlier won't auto-connect).
    await db.collection('ward').updateOne(
      {},
      { $set: { ...ward, setupAt: new Date().toISOString() }, $unset: { joinedAt: '' } },
      { upsert: true },
    );
    res.json(ward);
  }));

  // Mark the ward joined (set on first inbound WhatsApp msg by the agent; also callable for testing).
  r.post('/ward/joined', h(async (_req, res) => {
    const db = await getDb();
    const ward = await db.collection('ward').findOne({}, NO_ID);
    if (!ward?.whatsapp) { res.status(400).json({ error: 'No ward set up.' }); return; }
    const joinedAt = ward.joinedAt ?? new Date().toISOString();
    await db.collection('ward').updateOne({}, { $set: { joinedAt } });
    res.json({ ...ward, joinedAt });
  }));

  // Send (or re-send) the WhatsApp intro. Persists the ward if name/number provided.
  r.post('/ward/onboard', h(async (req, res) => {
    const db = await getDb();
    let ward: Ward | null;
    if (req.body?.whatsapp) {
      ward = { name: req.body.name ?? '', whatsapp: req.body.whatsapp };
      await db.collection('ward').updateOne({}, { $set: ward }, { upsert: true });
    } else {
      ward = (await db.collection('ward').findOne({}, NO_ID)) as Ward | null;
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

  // ── Activity / sales / alerts ─────────────────────────────────────────────────
  r.get('/activity', h(async (_req, res) => {
    const db = await getDb();
    res.json(await db.collection('activity').find({}, NO_ID).sort({ at: -1 }).toArray());
  }));

  r.get('/sales', h(async (_req, res) => {
    const db = await getDb();
    res.json(await db.collection('activity').find({ kind: 'purchase' }, NO_ID).sort({ at: -1 }).toArray());
  }));

  r.get('/alerts', h(async (_req, res) => {
    const db = await getDb();
    res.json(await db.collection('alerts').find({}, NO_ID).sort({ at: -1 }).toArray());
  }));

  r.post('/alerts/:id/resolve', h(async (req, res) => {
    const status = req.body?.status === 'approved' ? 'approved' : 'denied';
    const db = await getDb();
    await db.collection('alerts').updateOne({ id: req.params.id }, { $set: { status } });
    res.json({ id: req.params.id, status });
  }));

  // JSON error handler for this router.
  r.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[api] error', err.message);
    res.status(500).json({ error: err.message });
  });

  return r;
}
