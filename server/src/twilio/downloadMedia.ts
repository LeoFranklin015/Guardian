export interface MediaCredentials {
  /** Twilio Account SID — used as the HTTP Basic auth username. */
  accountSid: string;
  /** Twilio Auth Token — used as the HTTP Basic auth password. */
  authToken: string;
}

export interface DownloadedMedia {
  buffer: Buffer;
  contentType: string;
  bytes: number;
}

/**
 * Download a Twilio media attachment.
 *
 * Twilio's `MediaUrl{N}` points at the API host and requires HTTP Basic auth
 * (AccountSid:AuthToken). It typically 302-redirects to a short-lived,
 * pre-signed CDN URL; `fetch` follows the redirect (and per the fetch spec
 * drops the Authorization header on the cross-origin hop, which the signed
 * CDN URL does not need).
 */
export async function downloadMedia(url: string, creds: MediaCredentials): Promise<DownloadedMedia> {
  const auth = Buffer.from(`${creds.accountSid}:${creds.authToken}`).toString('base64');

  const res = await fetch(url, {
    headers: { Authorization: `Basic ${auth}` },
    redirect: 'follow',
  });

  if (!res.ok) {
    throw new Error(`Failed to download media from ${url}: ${res.status} ${res.statusText}`);
  }

  const contentType = res.headers.get('content-type') ?? 'application/octet-stream';
  const buffer = Buffer.from(await res.arrayBuffer());

  return { buffer, contentType, bytes: buffer.byteLength };
}
