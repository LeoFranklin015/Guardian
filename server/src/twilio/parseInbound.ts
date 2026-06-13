import type { InboundMessage, MediaItem } from './types.js';

/** Twilio inbound webhook params arrive as form fields; every value is a string. */
type TwilioParams = Record<string, string | undefined>;

function stripChannel(addr: string | undefined): string {
  if (!addr) return '';
  // Twilio channel addresses look like "whatsapp:+14155551234".
  const idx = addr.indexOf(':');
  return idx === -1 ? addr : addr.slice(idx + 1);
}

/**
 * Normalize a Twilio WhatsApp inbound webhook payload into an InboundMessage.
 * Pure: no I/O, no side effects.
 */
export function parseInboundMessage(params: TwilioParams): InboundMessage {
  const numMedia = Number.parseInt(params.NumMedia ?? '0', 10) || 0;

  const media: MediaItem[] = [];
  for (let i = 0; i < numMedia; i++) {
    const url = params[`MediaUrl${i}`];
    if (!url) continue;
    media.push({
      url,
      contentType: params[`MediaContentType${i}`] ?? 'application/octet-stream',
    });
  }

  const channelFrom = params.From ?? '';

  return {
    messageSid: params.MessageSid ?? '',
    from: stripChannel(channelFrom),
    channelFrom,
    to: stripChannel(params.To),
    waId: params.WaId ?? '',
    profileName: params.ProfileName ?? '',
    body: params.Body ?? '',
    media,
    hasMedia: media.length > 0,
  };
}
