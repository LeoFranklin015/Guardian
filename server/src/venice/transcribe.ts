import { VENICE_BASE, veniceKey } from './client.js';

/** Venice ASR model (Whisper large v3 handles ogg/opus from WhatsApp voice notes). */
export const ASR_MODEL = 'openai/whisper-large-v3';

/**
 * Transcribe audio bytes via Venice ASR (speech-to-text). Bills the Venice
 * balance. Throws on non-2xx (e.g. insufficient balance, unsupported format).
 */
export async function transcribeAudio(
  audio: Buffer,
  opts: { filename?: string; contentType?: string } = {},
): Promise<string> {
  const form = new FormData();
  const blob = new Blob([audio], { type: opts.contentType ?? 'application/octet-stream' });
  form.append('file', blob, opts.filename ?? 'voice-note.ogg');
  form.append('model', ASR_MODEL);

  const res = await fetch(`${VENICE_BASE}/audio/transcriptions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${veniceKey()}` },
    body: form,
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Venice ASR failed (${res.status}): ${body.slice(0, 200)}`);
  }

  const data = (await res.json()) as { text?: string };
  return (data.text ?? '').trim();
}
