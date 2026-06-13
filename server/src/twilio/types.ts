/** A single media attachment on an inbound WhatsApp message. */
export interface MediaItem {
  /** Twilio media URL (requires HTTP Basic auth to download). */
  url: string;
  /** MIME type, e.g. "image/jpeg", "audio/ogg", "application/pdf". */
  contentType: string;
}

/** A normalized inbound WhatsApp message, decoupled from Twilio's wire format. */
export interface InboundMessage {
  messageSid: string;
  /** Sender in E.164 with the `whatsapp:` prefix stripped, e.g. "+14155551234". */
  from: string;
  /** Original channel address as Twilio sent it, e.g. "whatsapp:+14155551234". */
  channelFrom: string;
  /** Recipient (our sandbox number) with the `whatsapp:` prefix stripped. */
  to: string;
  /** Sender's WhatsApp ID (usually the phone number without +). */
  waId: string;
  /** Sender's WhatsApp profile name (may be empty). */
  profileName: string;
  /** Text body (empty string for media-only messages). */
  body: string;
  media: MediaItem[];
  hasMedia: boolean;
}
