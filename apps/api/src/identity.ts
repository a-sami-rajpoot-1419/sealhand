import { AppError } from '@sealhand/shared';
import { z } from 'zod';

/** What we need from Supabase Auth: check a password, send and check a code, manage the user. */
export interface Identity {
  sendCode(email: string): Promise<void>;
  /** The user id, or null when the code is wrong or expired. */
  verifyCode(email: string, code: string): Promise<string | null>;
  /** The user id, or null when the address or password is wrong. */
  checkPassword(email: string, authSecret: string): Promise<string | null>;
  setPassword(userId: string, authSecret: string): Promise<void>;
  emailOf(userId: string): Promise<string>;
  deleteUser(userId: string): Promise<void>;
}

const signedIn = z.object({ access_token: z.string(), user: z.object({ id: z.uuid() }) });
const user = z.object({ email: z.string() });
const failure = z.object({ error_code: z.string() });

/** Answers that mean "the visitor got it wrong", as opposed to something being broken. */
const REFUSED = new Set([
  'otp_expired',
  'invalid_credentials',
  'email_not_confirmed',
  'user_not_found',
]);

/** Long enough to send an email. Without it, a stuck service would leave visitors waiting. */
const TIMEOUT_MS = 10_000;
const PASSWORD_ATTEMPTS = 3;

export function supabaseIdentity(
  url: string,
  secretKey: string,
  visitorAddress: string | null,
  background: (work: Promise<unknown>) => void,
): Identity {
  async function request(
    method: string,
    path: string,
    body?: unknown,
    userToken?: string,
  ): Promise<{ ok: true; data: unknown } | { ok: false; reason: string }> {
    const headers = new Headers({
      apikey: secretKey,
      'content-type': 'application/json',
    });
    // Supabase's secret keys are not tokens, so this header is only for a visitor's own token.
    if (userToken) headers.set('authorization', `Bearer ${userToken}`);
    // Lets Supabase apply its own limits per visitor instead of to all of us together.
    if (visitorAddress) headers.set('sb-forwarded-for', visitorAddress);
    let response: Response;
    try {
      response = await fetch(`${url}/auth/v1${path}`, {
        method,
        headers,
        body: body === undefined ? null : JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (cause) {
      throw new AppError('unavailable', { cause });
    }
    const data: unknown = await response.json().catch(() => null);
    if (response.ok) return { ok: true, data };
    if (response.status === 429) throw new AppError('rate_limited', { retryAfterSeconds: 60 });
    const reason = failure.safeParse(data).data?.error_code ?? `status ${response.status}`;
    if (REFUSED.has(reason)) return { ok: false, reason };
    throw new AppError('unavailable', { cause: new Error(`auth service: ${reason}`) });
  }

  /** We issue our own session, so the one Supabase opens is closed straight away. */
  function userFrom(result: Awaited<ReturnType<typeof request>>): string | null {
    if (!result.ok) return null;
    const { access_token: accessToken, user } = signedIn.parse(result.data);
    background(request('POST', '/logout?scope=local', undefined, accessToken));
    return user.id;
  }

  async function mustSucceed(method: string, path: string, body?: unknown): Promise<unknown> {
    const result = await request(method, path, body);
    if (result.ok) return result.data;
    throw new AppError('unavailable', { cause: new Error(`auth service: ${result.reason}`) });
  }

  return {
    async sendCode(email) {
      await mustSucceed('POST', '/otp', { email, create_user: true });
    },
    async verifyCode(email, code) {
      return userFrom(await request('POST', '/verify', { email, token: code, type: 'email' }));
    },
    async checkPassword(email, authSecret) {
      const body = { email, password: authSecret };
      return userFrom(await request('POST', '/token?grant_type=password', body));
    },
    async setPassword(userId, authSecret) {
      // By now the new keys are saved, so giving up here would leave a password that does not fit
      // them. Repeating it is harmless.
      for (let attempt = 1; ; attempt++) {
        try {
          await mustSucceed('PUT', `/admin/users/${userId}`, { password: authSecret });
          return;
        } catch (error) {
          if (attempt === PASSWORD_ATTEMPTS) throw error;
          await new Promise((resolve) => setTimeout(resolve, 250 * 2 ** attempt));
        }
      }
    },
    async emailOf(userId) {
      return user.parse(await mustSucceed('GET', `/admin/users/${userId}`)).email;
    },
    async deleteUser(userId) {
      await mustSucceed('DELETE', `/admin/users/${userId}`);
    },
  };
}
