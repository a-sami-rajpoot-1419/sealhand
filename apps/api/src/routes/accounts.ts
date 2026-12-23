import {
  acceptLegalRequest,
  type accountResponse,
  AppError,
  changePasswordRequest,
  changeRecoveryKeyRequest,
  createAccountRequest,
  deleteAccountRequest,
  listSharesResponse,
  type ListSharesResponse,
  type newPassword,
  type PasswordSettings,
  type pendingLegalResponse,
  recoverRequest,
  resetPasswordRequest,
  shareId,
  sendCodeRequest,
  signInRequest,
  signInSettingsRequest,
  type VaultResponse,
  verifyCodeRequest,
  type verifyCodeResponse,
} from '@sealhand/shared';
import { type Context, Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../app.ts';
import { decode, encode } from '../base64.ts';
import { call, type Sql } from '../db.ts';
import { limit, parse, readJson, senderHash } from '../guard.ts';
import { hashToken, keyedHash } from '../hash.ts';
import { type Identity, supabaseIdentity } from '../identity.ts';
import { services } from '../services.ts';
import { endSession, requireSession, sessionUser, startSession } from '../session.ts';

const DEFAULT_SETTINGS = { memory: 65536, iterations: 3 } as const;
const PAGE = 50;

/** Longer than Supabase Auth normally takes for either answer. */
const EVEN_MS = 800;
const EVEN_EMAIL_MS = 2000;

/**
 * Supabase Auth answers faster about an address it does not know, which would tell anyone whether a
 * person has an account. An answer without a result therefore waits for a fixed moment.
 */
async function evenly<T>(ms: number, work: Promise<T>): Promise<T> {
  const moment = new Promise((resolve) => setTimeout(resolve, ms));
  const result = await work;
  if (result === null || result === undefined) await moment;
  return result;
}

interface VaultRow {
  account_ref: string;
  sealed_vault_key: Uint8Array;
  sealed_identity: Uint8Array;
  sealed_signing_key: Uint8Array;
  recipient: string;
  signing_public_key: Uint8Array;
  plan_id: string;
}

const toVault = (row: VaultRow): VaultResponse => ({
  accountRef: row.account_ref,
  sealedVaultKey: encode(row.sealed_vault_key),
  sealedIdentity: encode(row.sealed_identity),
  sealedSigningKey: encode(row.sealed_signing_key),
  recipient: row.recipient,
  signingPublicKey: encode(row.signing_public_key),
  plan: row.plan_id,
});

function identity(c: Context<AppEnv>): Identity {
  const { SUPABASE_URL, SUPABASE_SECRET_KEY } = c.get('config');
  return supabaseIdentity(
    SUPABASE_URL,
    SUPABASE_SECRET_KEY,
    c.req.header('cf-connecting-ip') ?? null,
    (work) => {
      c.executionCtx.waitUntil(work);
    },
  );
}

const emailHash = (c: Context<AppEnv>, email: string): Promise<Uint8Array> =>
  keyedHash(c.get('config').HASH_KEY, 'email', email);

/**
 * Limits one network on one address tightly, and all networks on that address loosely. A tight
 * limit on the address alone would let anyone lock its owner out.
 */
async function limitSignIn(c: Context<AppEnv>, sql: Sql, email: string): Promise<void> {
  const key = c.get('config').HASH_KEY;
  const sender = await senderHash(c.req.raw, key);
  const pair = await keyedHash(key, 'sender+email', `${encode(sender)}:${email}`);
  await limit(sql, sender, 'auth.network');
  await limit(sql, pair, 'auth.attempt');
  await limit(sql, await emailHash(c, email), 'auth.address');
}

/** Sensitive changes ask for the password again, so an unlocked, unattended browser is not enough. */
async function confirmPassword(
  c: Context<AppEnv>,
  sql: Sql,
  auth: Identity,
  authSecret: string,
): Promise<{ session: Uint8Array; userId: string }> {
  const session = await requireSession(c);
  const userId = await sessionUser(sql, session, 'full');
  const email = await auth.emailOf(userId);
  await limitSignIn(c, sql, email);
  if ((await auth.checkPassword(email, authSecret)) !== userId) {
    throw new AppError('invalid_credentials');
  }
  return { session, userId };
}

async function hasAccount(sql: Sql, session: Uint8Array): Promise<boolean> {
  const [row] = await call(
    () => sql<{ found: boolean }[]>`select api.has_account(${session}) as found`,
  );
  return row?.found === true;
}

async function savePassword(
  sql: Sql,
  session: Uint8Array,
  recoveryHash: Uint8Array | null,
  { settings, sealedByPassword }: z.infer<typeof newPassword>,
): Promise<void> {
  await call(
    () => sql`select api.change_password(${session}, ${recoveryHash}, ${decode(settings.salt)},
      ${settings.memory}, ${settings.iterations}, ${decode(sealedByPassword)})`,
  );
}

export const accounts = new Hono<AppEnv>()
  .post('/code', async (c) => {
    const { email } = await readJson(c.req.raw, sendCodeRequest);
    const { sql } = services(c.get('config'));
    await limit(sql, await senderHash(c.req.raw, c.get('config').HASH_KEY), 'code.network');
    await limit(sql, await emailHash(c, email), 'code.address');
    await evenly(EVEN_EMAIL_MS, identity(c).sendCode(email));
    return c.body(null, 204);
  })

  .post('/code/verify', async (c) => {
    const { email, code } = await readJson(c.req.raw, verifyCodeRequest);
    const { sql } = services(c.get('config'));
    await limitSignIn(c, sql, email);
    const userId = await evenly(EVEN_MS, identity(c).verifyCode(email, code));
    if (!userId) throw new AppError('invalid_code');
    const session = await startSession(c, sql, userId, 'verified');
    const reply = { hasAccount: await hasAccount(sql, session) };
    return c.json<z.infer<typeof verifyCodeResponse>>(reply);
  })

  .post('/', async (c) => {
    const body = await readJson(c.req.raw, createAccountRequest);
    const session = await requireSession(c);
    const { sql } = services(c.get('config'));
    const auth = identity(c);
    const userId = await sessionUser(sql, session, 'verified');
    // The hash finds this account at sign-in, so it must come from the address that was verified.
    if ((await auth.emailOf(userId)) !== body.email) throw new AppError('bad_request');
    const { settings, sealedByPassword, authSecret } = body.password;
    const [hash, recoveryHash] = await Promise.all([
      emailHash(c, body.email),
      hashToken(body.recoveryToken),
    ]);
    // Someone with only the inbox must not be able to replace an existing account's password.
    if (await hasAccount(sql, session)) throw new AppError('conflict');
    // The password goes first: if the next step fails, there is still no account and this whole
    // request can simply be repeated.
    await auth.setPassword(userId, authSecret);
    await call(
      () => sql`select api.create_account(${session}, ${hash}, ${body.accountRef},
        ${decode(settings.salt)}, ${settings.memory}, ${settings.iterations},
        ${decode(sealedByPassword)}, ${decode(body.sealedByRecovery)},
        ${decode(body.sealedIdentity)}, ${decode(body.sealedSigningKey)}, ${body.recipient},
        ${decode(body.signingPublicKey)}, ${recoveryHash},
        ${JSON.stringify(body.accepted)}::text::jsonb)`,
    );
    await startSession(c, sql, userId, 'full');
    return c.body(null, 201);
  })

  .post('/sign-in/settings', async (c) => {
    const { email } = await readJson(c.req.raw, signInSettingsRequest);
    const key = c.get('config').HASH_KEY;
    const { sql } = services(c.get('config'));
    await limit(sql, await senderHash(c.req.raw, key), 'auth.settings');
    const [hash, made] = await Promise.all([
      emailHash(c, email),
      // Same made-up answer every time, so repeating the question reveals nothing.
      keyedHash(key, 'made-up salt', email),
    ]);
    const [row] = await call(
      () => sql<{ kdf_salt: Uint8Array; kdf_memory: number; kdf_iterations: number }[]>`
        select * from api.sign_in_settings(${hash})`,
    );
    return c.json<PasswordSettings>(
      row
        ? { salt: encode(row.kdf_salt), memory: row.kdf_memory, iterations: row.kdf_iterations }
        : { salt: encode(made.slice(0, 16)), ...DEFAULT_SETTINGS },
    );
  })

  .post('/sign-in', async (c) => {
    const { email, authSecret } = await readJson(c.req.raw, signInRequest);
    const { sql } = services(c.get('config'));
    await limitSignIn(c, sql, email);
    const userId = await evenly(EVEN_MS, identity(c).checkPassword(email, authSecret));
    if (!userId) throw new AppError('invalid_credentials');
    const session = await startSession(c, sql, userId, 'full');
    const [row] = await call(() => sql<VaultRow[]>`select * from api.get_vault(${session})`);
    if (!row) throw new AppError('invalid_credentials');
    return c.json(toVault(row));
  })

  .post('/sign-out', async (c) => {
    await endSession(c, services(c.get('config')).sql);
    return c.body(null, 204);
  })

  .post('/recover', async (c) => {
    const { recoveryToken } = await readJson(c.req.raw, recoverRequest);
    const session = await requireSession(c);
    const { sql } = services(c.get('config'));
    await limit(sql, session, 'auth.recover');
    const hash = await hashToken(recoveryToken);
    const [row] = await call(
      () => sql<VaultRow[]>`select * from api.get_vault_for_recovery(${session}, ${hash})`,
    );
    if (!row) throw new AppError('wrong_recovery_key');
    return c.json(toVault(row));
  })

  .post('/reset-password', async (c) => {
    const { recoveryToken, password } = await readJson(c.req.raw, resetPasswordRequest);
    const session = await requireSession(c);
    const { sql } = services(c.get('config'));
    await limit(sql, session, 'auth.recover');
    const userId = await sessionUser(sql, session, 'verified');
    // Checks the recovery key first: a stranger with only the inbox must not reach the next line.
    await savePassword(sql, session, await hashToken(recoveryToken), password);
    await identity(c).setPassword(userId, password.authSecret);
    await startSession(c, sql, userId, 'full');
    return c.body(null, 204);
  })

  .get('/', async (c) => {
    const session = await requireSession(c);
    const userId = await sessionUser(services(c.get('config')).sql, session, 'full');
    return c.json<z.infer<typeof accountResponse>>({ email: await identity(c).emailOf(userId) });
  })

  .get('/legal', async (c) => {
    const session = await requireSession(c);
    const { sql } = services(c.get('config'));
    const rows = await call(
      () => sql<{ id: string }[]>`select id from api.pending_agreements(${session})`,
    );
    return c.json<z.infer<typeof pendingLegalResponse>>({ pending: rows.map(({ id }) => id) });
  })

  .post('/legal', async (c) => {
    const { accepted } = await readJson(c.req.raw, acceptLegalRequest);
    const session = await requireSession(c);
    const { sql } = services(c.get('config'));
    await call(
      () => sql`select api.accept_legal(${session}, ${JSON.stringify(accepted)}::text::jsonb)`,
    );
    return c.body(null, 204);
  })

  .get('/vault', async (c) => {
    const session = await requireSession(c);
    const { sql } = services(c.get('config'));
    const [row] = await call(() => sql<VaultRow[]>`select * from api.get_vault(${session})`);
    if (!row) throw new AppError('unauthenticated');
    return c.json(toVault(row));
  })

  .post('/password', async (c) => {
    const { currentAuthSecret, password } = await readJson(c.req.raw, changePasswordRequest);
    const { sql } = services(c.get('config'));
    const auth = identity(c);
    const { session, userId } = await confirmPassword(c, sql, auth, currentAuthSecret);
    await savePassword(sql, session, null, password);
    await auth.setPassword(userId, password.authSecret);
    return c.body(null, 204);
  })

  .post('/recovery-key', async (c) => {
    const body = await readJson(c.req.raw, changeRecoveryKeyRequest);
    const { sql } = services(c.get('config'));
    const { session } = await confirmPassword(c, sql, identity(c), body.currentAuthSecret);
    const hash = await hashToken(body.recoveryToken);
    await call(
      () =>
        sql`select api.change_recovery_key(${session}, ${decode(body.sealedByRecovery)}, ${hash})`,
    );
    return c.body(null, 204);
  })

  .post('/delete', async (c) => {
    const { currentAuthSecret } = await readJson(c.req.raw, deleteAccountRequest);
    const { sql } = services(c.get('config'));
    const auth = identity(c);
    const { userId } = await confirmPassword(c, sql, auth, currentAuthSecret);
    await auth.deleteUser(userId);
    await endSession(c, sql);
    return c.body(null, 204);
  })

  .get('/shares', async (c) => {
    const session = await requireSession(c);
    const before = parse(z.iso.datetime().nullable(), c.req.query('before') ?? null);
    const { sql } = services(c.get('config'));
    const rows = await call(
      () =>
        sql<
          {
            id: string;
            state: ListSharesResponse['shares'][number]['state'];
            sealed_label: Uint8Array | null;
            size_bytes: string;
            opens: number;
            max_opens: number | null;
            has_password: boolean;
            created_at: Date;
            expires_at: Date;
          }[]
        >`select * from api.list_shares(${session}, ${before}, ${PAGE})`,
    );
    const shares = rows.map((row) => ({
      id: row.id,
      state: row.state,
      sealedLabel: row.sealed_label && encode(row.sealed_label),
      size: Number(row.size_bytes),
      opens: row.opens,
      maxOpens: row.max_opens,
      hasPassword: row.has_password,
      createdAt: row.created_at.toISOString(),
      expiresAt: row.expires_at.toISOString(),
    }));
    const next = shares.length === PAGE ? (shares.at(-1)?.createdAt ?? null) : null;
    return c.json(listSharesResponse.parse({ shares, next }));
  })

  .delete('/shares/:id', async (c) => {
    const session = await requireSession(c);
    const { sql } = services(c.get('config'));
    await call(
      () => sql`select api.revoke_share(${parse(shareId, c.req.param('id'))}, null, ${session})`,
    );
    return c.body(null, 204);
  });
