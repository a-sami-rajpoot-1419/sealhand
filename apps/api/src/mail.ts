import type { Config } from './env.ts';
import { describeError, log } from './log.ts';

const ADDRESS = 'https://api.brevo.com/v3/smtp/email';
const TIMEOUT_MS = 10_000;

interface Email {
  to: string;
  subject: string;
  text: string;
}

/**
 * Sends one plain-text email. It never throws, because nothing a visitor does should fail when an
 * email about it cannot be sent. Codes for signing in do not come from here: Supabase sends those.
 */
export async function sendEmail(config: Config, kind: string, email: Email): Promise<boolean> {
  if (!config.BREVO_API_KEY || !config.OPERATOR_EMAIL) {
    log('warn', 'email_not_set_up', { kind });
    return false;
  }
  try {
    const response = await fetch(ADDRESS, {
      method: 'POST',
      headers: { 'api-key': config.BREVO_API_KEY, 'content-type': 'application/json' },
      body: JSON.stringify({
        sender: { name: 'Sealhand', email: config.OPERATOR_EMAIL },
        to: [{ email: email.to }],
        subject: email.subject,
        textContent: email.text,
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    await response.body?.cancel();
    // The answer can repeat the address, so only its status is logged.
    if (!response.ok) throw new Error(`email service status ${response.status}`);
    return true;
  } catch (error) {
    log('error', 'email_failed', { kind, error: describeError(error) });
    return false;
  }
}
