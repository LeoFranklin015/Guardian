# server — WhatsApp messaging layer (Phase: Twilio first)

The ward's input/output channel. Right now it is a standalone **echo bot** — no AI,
no chain yet — so the Twilio WhatsApp surface can be proven on its own (CLAUDE.md
§11.5/§11.6, spike A1). Everything is wired to drop the agent logic in next.

## What's here

| File | Responsibility |
|---|---|
| `src/config.ts` | Validated env config (fails fast naming missing vars) |
| `src/twilio/parseInbound.ts` | Twilio webhook params → normalized `InboundMessage` (pure) |
| `src/twilio/buildOutbound.ts` | Normalized reply → Twilio `messages.create` params (pure) |
| `src/twilio/validateSignature.ts` | `X-Twilio-Signature` verification (rejects forgeries) |
| `src/twilio/downloadMedia.ts` | Auth'd download of voice notes / images, follows the CDN redirect |
| `src/twilio/client.ts` | Twilio REST client + `sendWhatsAppMessage` |
| `src/server.ts` | Express app: `POST /twilio/inbound` (echo) + `GET /health` |
| `src/scripts/check.ts` | Read-only Twilio credential check (`npm run check`) |
| `src/scripts/send.ts` | Send a WhatsApp message from the CLI (`npm run send`) |

## Commands

```bash
npm test          # 24 unit/integration tests (no network, no creds needed)
npm run typecheck # tsc --noEmit
npm run check     # verify Twilio creds in ../.env are valid (read-only)
npm run start     # boot the server (reads ../.env)
npm run dev       # boot with watch-reload
npm run send -- +1XXXXXXXXXX "message"   # send a WhatsApp message
```

## Environment (`../.env`)

`PORT`, `PUBLIC_URL`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`,
`TWILIO_WHATSAPP_FROM`, `SKIP_TWILIO_VALIDATION`. See `../.env.example`.

> **Critical for inbound:** `PUBLIC_URL` must equal the exact public URL Twilio
> calls (your tunnel/host). The signature is computed over that URL, so a mismatch
> makes every real request return **403**.

## Live sandbox test — runbook

**Outbound (no tunnel needed):**
1. From your phone's WhatsApp, send `join <sandbox-code>` to **+1 415 523 8886**
   (code is in Twilio Console → Messaging → Try it out → WhatsApp sandbox).
2. `npm run send -- +<your-number> "Setup complete — text me anything."`
3. You receive the WhatsApp message. ✅ outbound proven.

**Inbound (needs a public URL):**
1. Start the server: `npm run start`.
2. In another terminal, start a tunnel: `cloudflared tunnel --url http://localhost:3000`
   (or `ngrok http 3000`). Copy the `https://…` URL it prints.
3. Set `PUBLIC_URL` in `../.env` to that URL (no trailing slash) and restart the server.
4. Twilio Console → WhatsApp sandbox → **"When a message comes in"** =
   `https://<tunnel>/twilio/inbound`, method **POST**. Save.
5. From your joined phone, send the bot a text → you get `You said: …`.
6. Send a voice note → reply confirms the audio mime type + byte size (media download works).
7. Send a photo → reply confirms the image mime type + bytes.
   ✅ inbound + media proven (this is what later phases feed into Venice ASR/vision).
