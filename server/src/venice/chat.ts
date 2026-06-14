import { VENICE_BASE, veniceKey } from './client.js';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ChatOpts {
  model?: string;
  maxTokens?: number;
  temperature?: number;
  /** Ask Venice for a strict JSON object response. */
  json?: boolean;
}

/** Venice chat/completions (OpenAI-compatible). Returns the message content. */
export async function chat(messages: ChatMessage[], opts: ChatOpts = {}): Promise<string> {
  const res = await fetch(`${VENICE_BASE}/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${veniceKey()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: opts.model ?? 'mistral-small-3-2-24b-instruct',
      messages,
      max_tokens: opts.maxTokens ?? 400,
      temperature: opts.temperature ?? 0,
      ...(opts.json ? { response_format: { type: 'json_object' } } : {}),
    }),
  });
  if (!res.ok) {
    throw new Error(`Venice chat failed (${res.status}): ${(await res.text()).slice(0, 200)}`);
  }
  const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  return data.choices?.[0]?.message?.content ?? '';
}
