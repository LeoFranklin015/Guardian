import express from 'express';
import twilio from 'twilio';
import type { AppConfig } from './config.js';
import { validateTwilioSignature } from './twilio/validateSignature.js';
import { parseInboundMessage } from './twilio/parseInbound.js';
import { downloadMedia } from './twilio/downloadMedia.js';
import { transcribeAudio } from './venice/transcribe.js';
import type { InboundMessage } from './twilio/types.js';

const { MessagingResponse } = twilio.twiml;

/**
 * Echo-bot reply. Proves the ward's input/output channel works end to end —
 * text round-trips, and any media is actually downloadable from Twilio — before
 * AI or chain logic is layered on. Media download failures degrade gracefully.
 */
export async function composeEchoReply(message: InboundMessage, config: AppConfig): Promise<string> {
  const lines: string[] = [];
  if (message.body) lines.push(`You said: ${message.body}`);

  for (const item of message.media) {
    try {
      const media = await downloadMedia(item.url, {
        accountSid: config.twilio.accountSid,
        authToken: config.twilio.authToken,
      });

      if (item.contentType.startsWith('audio/')) {
        // Voice note → Venice ASR → transcript (degrades gracefully if Venice is unfunded).
        try {
          const transcript = await transcribeAudio(media.buffer, {
            contentType: item.contentType,
            filename: 'voice-note.ogg',
          });
          lines.push(transcript ? `You said: ${transcript}` : 'I could not make out any words in that voice note.');
        } catch (err) {
          lines.push(`Got your voice note (${media.bytes} bytes) — I couldn't transcribe it just now.`);
          console.error('Venice ASR failed', err);
        }
      } else {
        lines.push(`Got your ${media.contentType} (${media.bytes} bytes).`);
      }
    } catch (err) {
      lines.push(`I received a ${item.contentType} attachment but could not download it.`);
      console.error('media download failed', { url: item.url, err });
    }
  }

  if (lines.length === 0) lines.push('Got your message.');
  return lines.join('\n');
}

export function createApp(config: AppConfig) {
  const app = express();
  app.use(express.urlencoded({ extended: false }));

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  app.post('/twilio/inbound', async (req, res) => {
    const params = (req.body ?? {}) as Record<string, string>;
    const url = `${config.publicUrl}${req.originalUrl}`;

    if (!config.skipTwilioValidation) {
      const signature = req.header('x-twilio-signature') ?? '';
      const valid = validateTwilioSignature({
        authToken: config.twilio.authToken,
        signature,
        url,
        params,
      });
      if (!valid) {
        console.warn('Rejected inbound message: invalid Twilio signature', { url });
        res.status(403).type('text/plain').send('Invalid Twilio signature');
        return;
      }
    }

    try {
      const message = parseInboundMessage(params);
      console.log('Inbound message', {
        from: message.from,
        profileName: message.profileName,
        body: message.body,
        media: message.media.map((m) => m.contentType),
      });

      const replyText = await composeEchoReply(message, config);

      const twiml = new MessagingResponse();
      twiml.message(replyText);
      res.type('text/xml').send(twiml.toString());
    } catch (err) {
      // Reply 200 with a generic message so Twilio does not retry-storm on a bug.
      console.error('Failed to handle inbound message', err);
      const twiml = new MessagingResponse();
      twiml.message('Sorry — something went wrong handling that. Please try again.');
      res.type('text/xml').send(twiml.toString());
    }
  });

  return app;
}
