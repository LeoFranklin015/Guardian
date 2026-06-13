/** Input for an outbound WhatsApp reply, in plain E.164 (whatsapp: prefix optional). */
export interface OutboundInput {
  to: string;
  from: string;
  body?: string;
  /** A single media URL or several; will be normalized to an array. */
  mediaUrl?: string | string[];
}

/** Shape accepted by Twilio's `client.messages.create(...)`. */
export interface OutboundParams {
  to: string;
  from: string;
  body?: string;
  mediaUrl?: string[];
}

function withChannel(addr: string): string {
  return addr.startsWith('whatsapp:') ? addr : `whatsapp:${addr}`;
}

/**
 * Build the params object for a Twilio WhatsApp send.
 * Pure: ensures the `whatsapp:` channel prefix and normalizes mediaUrl to an array.
 * Throws if there is nothing to send (Twilio requires a body or media).
 */
export function buildOutboundMessage(input: OutboundInput): OutboundParams {
  const hasBody = typeof input.body === 'string' && input.body.length > 0;
  const hasMedia = input.mediaUrl !== undefined &&
    (Array.isArray(input.mediaUrl) ? input.mediaUrl.length > 0 : input.mediaUrl.length > 0);

  if (!hasBody && !hasMedia) {
    throw new Error('Outbound message must include a body or media.');
  }

  const params: OutboundParams = {
    to: withChannel(input.to),
    from: withChannel(input.from),
  };
  if (hasBody) params.body = input.body;
  if (hasMedia) {
    params.mediaUrl = Array.isArray(input.mediaUrl) ? input.mediaUrl : [input.mediaUrl as string];
  }
  return params;
}
