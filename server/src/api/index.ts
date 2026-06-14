import express from 'express';
import cors from 'cors';
import { createApiRouter } from './router.js';
import { buildJoinLink } from './onboard.js';
import { getDb, closeDb } from '../db/mongo.js';

/**
 * Standalone dashboard API server (Mongo-backed). Kept separate from the agent
 * server so it boots fast (no Twilio/chain setup) and the dashboard can develop
 * against it independently. Run with: `npm run api`.
 */
const app = express();
app.use(cors()); // dev: allow the Next dashboard origin

app.get('/health', (_req, res) => res.json({ status: 'ok' }));
// Sandbox join link config — no DB needed, so mounted before the /api router.
app.get('/api/config', (_req, res) => res.json(buildJoinLink()));
app.use('/api', createApiRouter());

const port = Number.parseInt(process.env.API_PORT ?? '4000', 10) || 4000;

// Fail fast if Mongo is unreachable, rather than 500ing on the first request.
try {
  await getDb();
  console.log('MongoDB connected');
} catch (err) {
  console.error('MongoDB connection failed:', (err as Error).message);
  process.exit(1);
}

const server = app.listen(port, () => {
  console.log(`Dashboard API live on :${port}`);
  console.log(`  GET  /api/merchants | /api/products | /api/grant | /api/activity | /api/alerts`);
  console.log(`  POST /api/merchants | /api/products | /api/grant`);
});

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => { server.close(); closeDb().finally(() => process.exit(0)); });
}
