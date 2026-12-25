import { AppError, type AuthenticatorSetup } from '@sealhand/shared';
import { z } from 'zod';

/** What we need from Supabase Auth: check a password, send and check a code, manage the user. */
export interface Identity {
  /** With `page`, the email also has a button that opens that address of ours. */
  sendCode(email: string, page: string | null): Promise<void>;
  /** The user id, or null when the code is wrong or expired. */
  verifyCode(email: string, code: string): Promise<string | null>;
  /** Null when the address or password is wrong. Close the result when done with it. */
  checkPassword(email: string, authSecret: string): Promise<SignedIn | null>;
  /** For someone who proved who they are in another way. Sends no email. */
  actAs(email: string): Promise<SignedIn>;
  setPassword(userId: string, authSecret: string): Promise<void>;
  setEmail(userId: string, email: string): Promise<void>;
  find(userId: string): Promise<{ email: string; authenticator: string | null }>;
  removeAuthenticator(userId: string, factorId: string): Promise<void>;
  deleteUser(userId: string): Promise<void>;
}

/** A short session at Supabase Auth, which is what it wants for anything about an authenticator. */
export interface SignedIn {
  userId: string;
  /** The id of the authenticator that this person must use, if any. */
  authenticator: string | null;
  /** Starts a new authenticator. It counts only after `checkAuthenticator` accepted a code. */
  addAuthenticator(): Promise<AuthenticatorSetup>;
  /** The id of an authenticator that was added but never confirmed. */
  unconfirmed: string | null;
  checkAuthenticator(factorId: string, code: string): Promise<boolean>;
  close(): void;
}

const factors = z
  .array(z.object({ id: z.uuid(), status: z.string(), factor_type: z.string() }))
  .nullish()
  .transform((list) => {
    const own = (list ?? []).filter((factor) => factor.factor_type === 'totp');
    return {
      verified: own.find((factor) => factor.status === 'verified')?.id ?? null,
      unverified: own.filter((factor) => factor.status !== 'verified').map(({ id }) => id),
    };
  });
const signedIn = z.object({
  access_token: z.string(),
  user: z.object({ id: z.uuid(), factors }),
});
const user = z.object({ email: z.string(), factors });
const magicLink = z.object({ hashed_token: z.string() });
const enrolled = z.object({ totp: z.object({ secret: z.string(), uri: z.string() }) });
const challenge = z.object({ id: z.uuid() });
const failure = z.object({ error_code: z.string() });

/** Answers that mean "the visitor got it wrong", as opposed to something being broken. */
const REFUSED = new Set([
  'otp_expired',
  'invalid_credentials',
  'email_not_confirmed',
  'user_not_found',
  'mfa_verification_failed',
  'mfa_challenge_expired',
]);

/** Long enough to send an email. Without it, a stuck service would leave visitors waiting. */
const TIMEOUT_MS = 10_000;
const ATTEMPTS = 3;
const ISSUER = 'Sealhand';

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

  async function mustSucceed(
    method: string,
    path: string,
    body?: unknown,
    userToken?: string,
  ): Promise<unknown> {
    const result = await request(method, path, body, userToken);
    if (result.ok) return result.data;
    throw new AppError('unavailable', { cause: new Error(`auth service: ${result.reason}`) });
  }

  /**
   * For a change that must follow one we already saved, so giving up would leave the two apart.
   * Repeating it is harmless.
   */
  async function insist(method: string, path: string, body: unknown): Promise<void> {
    for (let attempt = 1; ; attempt++) {
      try {
        await mustSucceed(method, path, body);
        return;
      } catch (error) {
        if (attempt === ATTEMPTS) throw error;
        await new Promise((resolve) => setTimeout(resolve, 250 * 2 ** attempt));
      }
    }
  }

  function open(data: unknown): SignedIn {
    const { access_token: token, user } = signedIn.parse(data);
    const { verified, unverified } = user.factors;
    return {
      userId: user.id,
      authenticator: verified,
      unconfirmed: unverified[0] ?? null,
      async addAuthenticator() {
        for (const id of unverified) {
          await mustSucceed('DELETE', `/admin/users/${user.id}/factors/${id}`);
        }
        const body = { factor_type: 'totp', issuer: ISSUER, friendly_name: ISSUER };
        return enrolled.parse(await mustSucceed('POST', '/factors', body, token)).totp;
      },
      async checkAuthenticator(factorId, code) {
        const path = `/factors/${factorId}`;
        const { id } = challenge.parse(await mustSucceed('POST', `${path}/challenge`, {}, token));
        const result = await request('POST', `${path}/verify`, { challenge_id: id, code }, token);
        return result.ok;
      },
      close() {
        background(request('POST', '/logout?scope=local', undefined, token));
      },
    };
  }

  return {
    async sendCode(email, page) {
      const query = page ? `?redirect_to=${encodeURIComponent(page)}` : '';
      await mustSucceed('POST', `/otp${query}`, { email, create_user: true });
    },
    async verifyCode(email, code) {
      const result = await request('POST', '/verify', { email, token: code, type: 'email' });
      if (!result.ok) return null;
      // We issue our own session, so the one Supabase opens is closed straight away.
      const session = open(result.data);
      session.close();
      return session.userId;
    },
    async checkPassword(email, authSecret) {
      const body = { email, password: authSecret };
      const result = await request('POST', '/token?grant_type=password', body);
      return result.ok ? open(result.data) : null;
    },
    async actAs(email) {
      const link = await mustSucceed('POST', '/admin/generate_link', { type: 'magiclink', email });
      const { hashed_token: hash } = magicLink.parse(link);
      return open(await mustSucceed('POST', '/verify', { type: 'magiclink', token_hash: hash }));
    },
    async setPassword(userId, authSecret) {
      await insist('PUT', `/admin/users/${userId}`, { password: authSecret });
    },
    async setEmail(userId, email) {
      await insist('PUT', `/admin/users/${userId}`, { email, email_confirm: true });
    },
    async find(userId) {
      const { email, factors } = user.parse(await mustSucceed('GET', `/admin/users/${userId}`));
      return { email, authenticator: factors.verified };
    },
    async removeAuthenticator(userId, factorId) {
      await mustSucceed('DELETE', `/admin/users/${userId}/factors/${factorId}`);
    },
    async deleteUser(userId) {
      await mustSucceed('DELETE', `/admin/users/${userId}`);
    },
  };
}
