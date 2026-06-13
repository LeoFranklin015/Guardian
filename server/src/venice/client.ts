export const VENICE_BASE = 'https://api.venice.ai/api/v1';

/** Venice standard API key (Bearer). Chain-independent — bills a Venice balance. */
export function veniceKey(): string {
  const k = process.env.VENICE_API_KEY;
  if (!k) throw new Error('VENICE_API_KEY is not set in .env');
  return k;
}
