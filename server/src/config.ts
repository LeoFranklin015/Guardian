export interface AppConfig {
  port: number;
  /** Public base URL Twilio reaches us at; used to rebuild the signed URL. No trailing slash. */
  publicUrl: string;
  twilio: {
    accountSid: string;
    authToken: string;
    /** Sandbox sender, e.g. "whatsapp:+14155238886". */
    whatsappFrom: string;
  };
  /** Dev-only: skip X-Twilio-Signature checks. Never enable in a deployed env. */
  skipTwilioValidation: boolean;
}

type Env = Record<string, string | undefined>;

const REQUIRED = ['TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_WHATSAPP_FROM', 'PUBLIC_URL'] as const;

/**
 * Read and validate configuration from an environment map (defaults to process.env).
 * Fails fast with a single error naming every missing required variable.
 */
export function loadConfig(env: Env = process.env): AppConfig {
  const missing = REQUIRED.filter((key) => !env[key] || env[key]!.trim() === '');
  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }

  return {
    port: Number.parseInt(env.PORT ?? '3000', 10) || 3000,
    publicUrl: env.PUBLIC_URL!.replace(/\/+$/, ''),
    twilio: {
      accountSid: env.TWILIO_ACCOUNT_SID!,
      authToken: env.TWILIO_AUTH_TOKEN!,
      whatsappFrom: env.TWILIO_WHATSAPP_FROM!,
    },
    skipTwilioValidation: env.SKIP_TWILIO_VALIDATION === 'true',
  };
}
