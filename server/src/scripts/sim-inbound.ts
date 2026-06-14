/**
 * Fire a REAL signed Twilio inbound webhook at the LIVE server (port 3000) to
 * test the full chain: POST /twilio/inbound → signature check → handleWardMessage
 * → agent buys from the seller mounted on the SAME server → TwiML reply.
 * Usage: npm run sim -- "buy the metformin refill"
 */
import twilio from 'twilio';
import { loadConfig } from '../config.js';

const config = loadConfig();
const body = process.argv[2] ?? 'buy the metformin refill';
const signedUrl = `${config.publicUrl}/twilio/inbound`; // server validates against publicUrl + path

const params: Record<string, string> = {
  MessageSid: 'SMsim001',
  From: 'whatsapp:+917010562528',
  To: 'whatsapp:+14155238886',
  Body: body,
  NumMedia: '0',
  ProfileName: 'Grandma',
};
const signature = twilio.getExpectedTwilioSignature(config.twilio.authToken, signedUrl, params);

console.log(`POST /twilio/inbound  Body="${body}"`);
const res = await fetch('http://localhost:3000/twilio/inbound', {
  method: 'POST',
  headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-twilio-signature': signature },
  body: new URLSearchParams(params).toString(),
});
console.log('HTTP', res.status);
console.log(await res.text());
