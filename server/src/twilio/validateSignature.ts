import twilio from 'twilio';

export interface SignatureCheck {
  /** Twilio account auth token (the signing secret). */
  authToken: string;
  /** Value of the `X-Twilio-Signature` request header. */
  signature: string;
  /** The exact public URL Twilio posted to (scheme + host + path, no body). */
  url: string;
  /** The inbound form parameters, as a flat string map. */
  params: Record<string, string>;
}

/**
 * Verify that an inbound request genuinely came from Twilio.
 * Twilio computes HMAC-SHA1 over the full URL plus the alphabetically-sorted
 * POST params; we delegate to the SDK so the algorithm stays authoritative.
 */
export function validateTwilioSignature({ authToken, signature, url, params }: SignatureCheck): boolean {
  if (!signature) return false;
  return twilio.validateRequest(authToken, signature, url, params);
}
