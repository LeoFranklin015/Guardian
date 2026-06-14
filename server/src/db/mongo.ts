import { MongoClient, type Db } from 'mongodb';

/**
 * Lazy MongoDB singleton. Reads MONGODB_URI / MONGODB_DB from the env (the root
 * `.env`, loaded by the api script via --env-file). Only the backend opens this
 * connection — the dashboard reaches the data through the /api REST layer.
 */
let client: MongoClient | null = null;
let dbPromise: Promise<Db> | null = null;

export function getDb(): Promise<Db> {
  if (dbPromise) return dbPromise;
  const uri = process.env.MONGODB_URI ?? process.env.MONGO_URI;
  if (!uri || uri.trim() === '') {
    return Promise.reject(new Error('MONGODB_URI (or MONGO_URI) is not set in the root .env'));
  }
  client = new MongoClient(uri);
  dbPromise = client.connect().then(() => client!.db(process.env.MONGODB_DB || process.env.MONGO_DB || 'aegis'));
  return dbPromise;
}

export async function closeDb(): Promise<void> {
  await client?.close();
  client = null;
  dbPromise = null;
}
