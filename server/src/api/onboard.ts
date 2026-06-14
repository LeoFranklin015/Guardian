import twilio from 'twilio';
import { sendWhatsAppMessage } from '../twilio/client.js';

export interface Ward {
  name: string;
  whatsapp: string; // E.164, e.g. +9170...
}

/** The fresh intro the ward receives on WhatsApp after the guardian finishes setup. */
export function wardIntroMessage(_name?: string): string {
  return [
    `Hi 👋 I'm your personal assistant — your family set me up to help you with whatever you need, safely.`,
    '',
    `Just send me a message, a voice note, or a photo, and I'll take care of it and let you know what I did. No app, no wallet, nothing to install.`,
    '',
    `Whenever you're ready, just tell me what you need 🙂`,
  ].join('\n');
}

/**
 * Build the WhatsApp "click-to-join" link for the Twilio sandbox.
 * Opening it on the ward's phone pre-fills "join <keyword>" to the sandbox number;
 * the ward just presses Send to join (entering the 24h service window).
 */
export function buildJoinLink(): { sandboxNumber: string; keyword: string; joinLink: string; configured: boolean } {
  const from = process.env.TWILIO_WHATSAPP_FROM ?? '';
  const sandboxNumber = from.replace('whatsapp:', '').replace(/[^0-9]/g, '');
  const keyword = (process.env.TWILIO_SANDBOX_KEYWORD ?? '').trim();
  const joinText = keyword ? `join ${keyword}` : 'join';
  const joinLink = sandboxNumber ? `https://wa.me/${sandboxNumber}?text=${encodeURIComponent(joinText)}` : '';
  return { sandboxNumber, keyword, joinLink, configured: Boolean(sandboxNumber && keyword) };
}

/** Send the ward their onboarding message via Twilio WhatsApp. Returns the message SID. */
export async function sendWardIntro(ward: Ward): Promise<string> {
  const accountSid = process.env.TWILIO_ACCOUNT_SID;
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  const from = process.env.TWILIO_WHATSAPP_FROM;
  if (!accountSid || !authToken || !from) {
    throw new Error('Twilio is not configured in .env (TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN / TWILIO_WHATSAPP_FROM).');
  }
  const client = twilio(accountSid, authToken);
  return sendWhatsAppMessage(client, { to: ward.whatsapp, from, body: wardIntroMessage(ward.name) });
}
