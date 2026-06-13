import twilio from 'twilio';
import type { AppConfig } from '../config.js';
import { buildOutboundMessage, type OutboundInput } from './buildOutbound.js';

export type TwilioClient = ReturnType<typeof twilio>;

export function createTwilioClient(config: AppConfig): TwilioClient {
  return twilio(config.twilio.accountSid, config.twilio.authToken);
}

/** Send a WhatsApp message via the Twilio REST API; returns the message SID. */
export async function sendWhatsAppMessage(client: TwilioClient, input: OutboundInput): Promise<string> {
  const params = buildOutboundMessage(input);
  const msg = await client.messages.create(params);
  return msg.sid;
}
