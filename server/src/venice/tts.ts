import { VENICE_BASE, veniceKey } from './client.js';

/** Venice text-to-speech → mp3 bytes (for a WhatsApp voice reply). Bills the Venice balance. */
export async function synthesizeSpeech(text: string, opts: { model?: string; voice?: string } = {}): Promise<Buffer> {
  const res = await fetch(`${VENICE_BASE}/audio/speech`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${veniceKey()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: opts.model ?? 'tts-minimax-speech-02-hd',
      input: text,
      voice: opts.voice ?? 'CalmWoman', // valid minimax voice; warm + clear for an elderly ward
      response_format: 'mp3',
    }),
  });
  if (!res.ok) {
    throw new Error(`Venice TTS failed (${res.status}): ${(await res.text()).slice(0, 200)}`);
  }
  return Buffer.from(await res.arrayBuffer());
}
