import express from 'express';
import twilio from 'twilio';
import type { AppConfig } from './config.js';
import { validateTwilioSignature } from './twilio/validateSignature.js';
import { parseInboundMessage } from './twilio/parseInbound.js';
import { mountSeller } from './seller/server.js';
import { createApiRouter } from './api/router.js';
import { buildJoinLink } from './api/onboard.js';
import { getMedia } from './media/store.js';
import type { ListingStore } from './marketplace/types.js';
import type { InboundMessage } from './twilio/types.js';

const { MessagingResponse } = twilio.twiml;

export interface ServerDeps {
  /**
   * Handles a parsed ward message. Return `{ reply }` to answer inline via TwiML,
   * or `{}` to respond with an empty TwiML (the real reply is sent out-of-band via
   * the outbound API once async work — e.g. a settlement — completes).
   */
  onMessage: (message: InboundMessage) => Promise<{ reply?: string }>;
  /** If provided, the x402 seller storefront is mounted on this same app. */
  store?: ListingStore;
}

export function createApp(config: AppConfig, deps: ServerDeps) {
  const app = express();

  // x402 seller storefront (cors + paymentMiddleware + /buy routes) — only acts
  // on its configured routes, so it passes /twilio/inbound through untouched.
  if (deps.store) mountSeller(app, deps.store);

  app.use(express.urlencoded({ extended: false }));
  app.get('/health', (_req, res) => res.json({ status: 'ok' }));

  // Serves generated TTS clips so Twilio can fetch them as outbound WhatsApp media.
  app.get('/media/:id', (req, res) => {
    const item = getMedia(req.params.id);
    if (!item) {
      res.status(404).send('not found');
      return;
    }
    res.type(item.contentType).send(item.buffer);
  });

  // Dashboard API (Mongo-backed) mounted on the SAME server, so one process +
  // one tunnel serves both Twilio inbound and the dashboard's data.
  app.get('/api/config', (_req, res) => res.json(buildJoinLink()));
  app.use('/api', createApiRouter({ store: deps.store, baseUrl: `http://127.0.0.1:${config.port}` }));

  app.post('/twilio/inbound', async (req, res) => {
    const params = (req.body ?? {}) as Record<string, string>;
    const url = `${config.publicUrl}${req.originalUrl}`;

    if (!config.skipTwilioValidation) {
      const signature = req.header('x-twilio-signature') ?? '';
      if (!validateTwilioSignature({ authToken: config.twilio.authToken, signature, url, params })) {
        console.warn('Rejected inbound message: invalid Twilio signature', { url });
        res.status(403).type('text/plain').send('Invalid Twilio signature');
        return;
      }
    }

    const twiml = new MessagingResponse();
    try {
      const message = parseInboundMessage(params);
      console.log('Inbound', { from: message.from, body: message.body, media: message.media.map((m) => m.contentType) });
      const { reply } = await deps.onMessage(message);
      if (reply) twiml.message(reply); // empty TwiML when the reply follows via the outbound API
    } catch (err) {
      console.error('Failed to handle inbound message', err);
      twiml.message('Sorry — something went wrong handling that. Please try again.');
    }
    res.type('text/xml').send(twiml.toString());
  });

  return app;
}
