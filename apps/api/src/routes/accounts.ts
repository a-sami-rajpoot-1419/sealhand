import {
  acceptLegalRequest,
  type AccountResponse,
  AppError,
  authenticatorRequest,
  type AuthenticatorSetup,
  type backupCodesResponse,
  changeEmailRequest,
  changePasswordRequest,
  changeRecoveryKeyRequest,
  confirmAuthenticatorRequest,
  type confirmedResponse,
  createAccountRequest,
  deleteAccountRequest,
  listSharesResponse,
  type ListSharesResponse,
  type newPassword,
  type OverviewResponse,
  type PasswordSettings,
  type pendingLegalResponse,
  recoverRequest,
  resetPasswordRequest,
  saveProfileRequest,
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
import { type Identity, type SignedIn, supabaseIdentity } from '../identity.ts';
import { sendEmail } from '../mail.ts';
import { services } from '../services.ts';
import {
  endSession,
  optionalSession,
  requireSession,
  sessionUser,
  startSession,
} from '../session.ts';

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

/**
 * The second step for people who use an authenticator app. Only reached after the password or the
 * recovery key was right, so it tells a stranger nothing about an account.
 */
async function checkSecondFactor(
  c: Context<AppEnv>,
  sql: Sql,
  person: SignedIn,
  code: string | undefined,
): Promise<void> {
  if (!person.authenticator) return;
  if (code === undefined) throw new AppError('second_factor_needed');
  const key = c.get('config').HASH_KEY;
  await limit(sql, await keyedHash(key, 'second factor', person.userId), 'auth.factor');
  if (code.length === 6) {
    await refuseReuse(c, sql, person.userId, code);
    if (await person.checkAuthenticator(person.authenticator, code)) return;
  } else {
    const hash = await backupCodeHash(c, person.userId, code);
    const [row] = await call(
      () => sql<{ used: boolean }[]>`select api.use_backup_code(${person.userId}, ${hash}) as used`,
    );
    if (row?.used) return;
  }
  throw new AppError('invalid_second_factor');
}

/** An app's code stays valid for a while, so someone who saw it being typed could use it again. */
async function refuseReuse(
  c: Context<AppEnv>,
  sql: Sql,
  userId: string,
  code: string,
): Promise<void> {
  const used = await keyedHash(c.get('config').HASH_KEY, 'used code', `${userId}:${code}`);
  try {
    await limit(sql, used, 'auth.code_used');
  } catch (error) {
    if (error instanceof AppError && error.code === 'rate_limited') {
      throw new AppError('invalid_second_factor');
    }
    throw error;
  }
}

/** Someone already signed in only unlocks their page again, and gave the second step before. */
async function alreadyIn(c: Context<AppEnv>, sql: Sql, userId: string): Promise<boolean> {
  const session = await optionalSession(c);
  if (!session) return false;
  try {
    return (await sessionUser(sql, session, 'full')) === userId;
  } catch (error) {
    if (error instanceof AppError && ['unauthenticated', 'forbidden'].includes(error.code)) {
      return false;
    }
    throw error;
  }
}

const backupCodeHash = (c: Context<AppEnv>, userId: string, code: string): Promise<Uint8Array> =>
  keyedHash(c.get('config').HASH_KEY, 'backup code', `${userId}:${code}`);

/** 50 random bits each. Without i, l, o and u, which are easy to misread. */
const BACKUP_ALPHABET = '0123456789abcdefghjkmnpqrstvwxyz';
const BACKUP_CODES = 10;

async function newBackupCodes(c: Context<AppEnv>, sql: Sql, userId: string): Promise<string[]> {
  const codes = Array.from({ length: BACKUP_CODES }, () =>
    Array.from(crypto.getRandomValues(new Uint8Array(10)), (byte) =>
      BACKUP_ALPHABET.charAt(byte % BACKUP_ALPHABET.length),
    ).join(''),
  );
  const hashes = await Promise.all(codes.map((code) => backupCodeHash(c, userId, code)));
  const joined = new Uint8Array(hashes.flatMap((hash) => [...hash]));
  await call(() => sql`select api.set_backup_codes(${userId}, ${joined})`);
  return codes.map((code) => `${code.slice(0, 5)}-${code.slice(5)}`);
}

/**
 * Sensitive changes ask for the password again, and the second step if there is one, so an unlocked,
 * unattended browser is not enough.
 */
async function confirmPerson(
  c: Context<AppEnv>,
  sql: Sql,
  auth: Identity,
  confirmed: { currentAuthSecret: string; secondFactor?: string | undefined },
): Promise<{ session: Uint8Array; userId: string; email: string; person: SignedIn }> {
  const session = await requireSession(c);
  const userId = await sessionUser(sql, session, 'full');
  const { email } = await auth.find(userId);
  await limitSignIn(c, sql, email);
  const person = await auth.checkPassword(email, confirmed.currentAuthSecret);
  if (person?.userId !== userId) {
    person?.close();
    throw new AppError('invalid_credentials');
  }
  try {
    await checkSecondFactor(c, sql, person, confirmed.secondFactor);
  } catch (error) {
    person.close();
    throw error;
  }
  return { session, userId, email, person };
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

/**
 * Gives an account its new address. Our own table goes first, because it can refuse an address that is
 * taken. If Supabase then fails, the old address is put back.
 */
async function moveAccount(
  c: Context<AppEnv>,
  sql: Sql,
  auth: Identity,
  { session, userId, from, to }: { session: Uint8Array; userId: string; from: string; to: string },
  placeholder: string,
): Promise<void> {
  const [owner] = await call(
    () => sql<{ taken: boolean }[]>`select api.user_has_account(${placeholder}) as taken`,
  );
  if (owner?.taken !== false) throw new AppError('address_in_use');
  const [before, after] = await Promise.all([emailHash(c, from), emailHash(c, to)]);
  await call(() => sql`select api.change_email(${session}, ${after})`);
  try {
    // Asking for the code made an empty user for this address, which would be in the way.
    await auth.deleteUser(placeholder);
    await auth.setEmail(userId, to);
  } catch (error) {
    await call(() => sql`select api.change_email(${session}, ${before})`);
    throw error;
  }
  await sendEmail(c.get('config'), 'address_changed', {
    to: from,
    subject: 'Your Sealhand account has a new email address',
    title: 'Your email address was changed',
    parts: [
      {
        kind: 'text',
        text: 'Your Sealhand account has a new email address, so this one no longer signs in to it.',
      },
      {
        kind: 'text',
        text: `If that was not you, answer this email or write to ${c.get('config').OPERATOR_EMAIL ?? 'us'}.`,
      },
    ],
  });
}

export const accounts = new Hono<AppEnv>()
  .post('/code', async (c) => {
    const { email, page } = await readJson(c.req.raw, sendCodeRequest);
    const { sql } = services(c.get('config'));
    await limit(sql, await senderHash(c.req.raw, c.get('config').HASH_KEY), 'code.network');
    await limit(sql, await emailHash(c, email), 'code.address');
    await evenly(
      EVEN_EMAIL_MS,
      identity(c).sendCode(email, page ? `${c.get('config').APP_ORIGIN}/${page}` : null),
    );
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

  /** Lets someone go on after a reload or in another tab, for as long as the confirmation lasts. */
  .get('/code', async (c) => {
    const session = await requireSession(c);
    const { sql } = services(c.get('config'));
    const userId = await sessionUser(sql, session, 'verified');
    const [{ email }, found] = await Promise.all([
      identity(c).find(userId),
      hasAccount(sql, session),
    ]);
    return c.json<z.infer<typeof confirmedResponse>>({ email, hasAccount: found });
  })

  .post('/', async (c) => {
    const body = await readJson(c.req.raw, createAccountRequest);
    const session = await requireSession(c);
    const { sql } = services(c.get('config'));
    const auth = identity(c);
    const userId = await sessionUser(sql, session, 'verified');
    // The hash finds this account at sign-in, so it must come from the address that was verified.
    if ((await auth.find(userId)).email !== body.email) throw new AppError('bad_request');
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
    const full = await startSession(c, sql, userId, 'full');
    if (body.sealedProfile !== undefined) {
      const sealed = decode(body.sealedProfile);
      await call(() => sql`select api.save_profile(${full}, ${sealed})`);
    }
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
    const { email, authSecret, secondFactor } = await readJson(c.req.raw, signInRequest);
    const { sql } = services(c.get('config'));
    await limitSignIn(c, sql, email);
    const person = await evenly(EVEN_MS, identity(c).checkPassword(email, authSecret));
    if (!person) throw new AppError('invalid_credentials');
    try {
      if (!(await alreadyIn(c, sql, person.userId))) {
        await checkSecondFactor(c, sql, person, secondFactor);
      }
    } finally {
      person.close();
    }
    const session = await startSession(c, sql, person.userId, 'full');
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
    const { recoveryToken, password, secondFactor } = await readJson(
      c.req.raw,
      resetPasswordRequest,
    );
    const session = await requireSession(c);
    const { sql } = services(c.get('config'));
    await limit(sql, session, 'auth.recover');
    const userId = await sessionUser(sql, session, 'verified');
    const hash = await hashToken(recoveryToken);
    // A stranger with only the inbox must not get past this line.
    const [known] = await call(
      () => sql`select 1 from api.get_vault_for_recovery(${session}, ${hash})`,
    );
    if (!known) throw new AppError('wrong_recovery_key');
    const auth = identity(c);
    const { email, authenticator } = await auth.find(userId);
    if (authenticator) {
      const person = await auth.actAs(email);
      try {
        await checkSecondFactor(c, sql, person, secondFactor);
      } finally {
        person.close();
      }
    }
    await savePassword(sql, session, hash, password);
    await auth.setPassword(userId, password.authSecret);
    const full = await startSession(c, sql, userId, 'full');
    // Also repairs an account whose last change of address stopped halfway.
    const address = await emailHash(c, email);
    await call(() => sql`select api.change_email(${full}, ${address})`);
    return c.body(null, 204);
  })

  .get('/', async (c) => {
    const session = await requireSession(c);
    const { sql } = services(c.get('config'));
    const userId = await sessionUser(sql, session, 'full');
    const [[row], { email, authenticator }] = await Promise.all([
      call(
        () => sql<{ profile: Uint8Array | null; codes_left: number }[]>`
          select api.get_profile(${session}) as profile,
            api.backup_codes_left(${userId}) as codes_left`,
      ),
      identity(c).find(userId),
    ]);
    if (!row) throw new AppError('unauthenticated');
    return c.json<AccountResponse>({
      email,
      sealedProfile: row.profile && encode(row.profile),
      authenticator: authenticator !== null,
      backupCodesLeft: row.codes_left,
    });
  })

  /** The page calls this while someone is using it. Everything else leaves the idle clock alone. */
  .post('/active', async (c) => {
    const session = await requireSession(c);
    const { sql } = services(c.get('config'));
    await call(() => sql`select api.touch_session(${session})`);
    return c.body(null, 204);
  })

  .put('/profile', async (c) => {
    const { sealedProfile } = await readJson(c.req.raw, saveProfileRequest);
    const session = await requireSession(c);
    const { sql } = services(c.get('config'));
    await call(() => sql`select api.save_profile(${session}, ${decode(sealedProfile)})`);
    return c.body(null, 204);
  })

  .get('/overview', async (c) => {
    const session = await requireSession(c);
    const { sql } = services(c.get('config'));
    const [row] = await call(
      () =>
        sql<
          {
            active_links: number;
            opened_this_week: number;
            inbox_waiting: number;
            used_bytes: string;
            max_bytes: string;
            has_inbox: boolean;
          }[]
        >`select * from api.get_overview(${session})`,
    );
    if (!row) throw new AppError('unauthenticated');
    return c.json<OverviewResponse>({
      activeLinks: row.active_links,
      openedThisWeek: row.opened_this_week,
      inboxWaiting: row.inbox_waiting,
      usedBytes: Number(row.used_bytes),
      maxBytes: Number(row.max_bytes),
      hasInbox: row.has_inbox,
    });
  })

  .post('/authenticator', async (c) => {
    const body = await readJson(c.req.raw, authenticatorRequest);
    const { sql } = services(c.get('config'));
    const { person } = await confirmPerson(c, sql, identity(c), body);
    try {
      if (person.authenticator) throw new AppError('conflict');
      return c.json<AuthenticatorSetup>(await person.addAuthenticator());
    } finally {
      person.close();
    }
  })

  .post('/authenticator/confirm', async (c) => {
    const { currentAuthSecret, code } = await readJson(c.req.raw, confirmAuthenticatorRequest);
    const { sql } = services(c.get('config'));
    const { person, userId } = await confirmPerson(c, sql, identity(c), { currentAuthSecret });
    try {
      if (person.authenticator || !person.unconfirmed) throw new AppError('conflict');
      // Made first, so that nobody can end up with an authenticator and no way around it. Without an
      // authenticator they open nothing.
      const codes = await newBackupCodes(c, sql, userId);
      await refuseReuse(c, sql, userId, code);
      if (!(await person.checkAuthenticator(person.unconfirmed, code))) {
        throw new AppError('invalid_second_factor');
      }
      return c.json<z.infer<typeof backupCodesResponse>>({ codes });
    } finally {
      person.close();
    }
  })

  .post('/authenticator/backup-codes', async (c) => {
    const body = await readJson(c.req.raw, authenticatorRequest);
    const { sql } = services(c.get('config'));
    const { person, userId } = await confirmPerson(c, sql, identity(c), body);
    person.close();
    if (!person.authenticator) throw new AppError('conflict');
    const codes = await newBackupCodes(c, sql, userId);
    return c.json<z.infer<typeof backupCodesResponse>>({ codes });
  })

  .post('/authenticator/remove', async (c) => {
    const body = await readJson(c.req.raw, authenticatorRequest);
    const { sql } = services(c.get('config'));
    const auth = identity(c);
    const { person, userId } = await confirmPerson(c, sql, auth, body);
    person.close();
    if (person.authenticator) await auth.removeAuthenticator(userId, person.authenticator);
    await call(() => sql`select api.set_backup_codes(${userId}, ${new Uint8Array()})`);
    return c.body(null, 204);
  })

  .post('/email', async (c) => {
    const body = await readJson(c.req.raw, changeEmailRequest);
    const { sql } = services(c.get('config'));
    const auth = identity(c);
    const { session, userId, email, person } = await confirmPerson(c, sql, auth, body);
    person.close();
    if (body.email === email) throw new AppError('bad_request');
    await limitSignIn(c, sql, body.email);
    const placeholder = await auth.verifyCode(body.email, body.code);
    if (!placeholder) throw new AppError('invalid_code');
    const work = moveAccount(
      c,
      sql,
      auth,
      { session, userId, from: email, to: body.email },
      placeholder,
    );
    // Goes on when the page is closed, because stopping halfway would leave two addresses.
    c.executionCtx.waitUntil(work.catch(() => undefined));
    await work;
    return c.body(null, 204);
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
    const { password, ...confirmed } = await readJson(c.req.raw, changePasswordRequest);
    const { sql } = services(c.get('config'));
    const auth = identity(c);
    const { session, userId, person } = await confirmPerson(c, sql, auth, confirmed);
    person.close();
    await savePassword(sql, session, null, password);
    await auth.setPassword(userId, password.authSecret);
    return c.body(null, 204);
  })

  .post('/recovery-key', async (c) => {
    const body = await readJson(c.req.raw, changeRecoveryKeyRequest);
    const { sql } = services(c.get('config'));
    const { session, person } = await confirmPerson(c, sql, identity(c), body);
    person.close();
    const hash = await hashToken(body.recoveryToken);
    await call(
      () =>
        sql`select api.change_recovery_key(${session}, ${decode(body.sealedByRecovery)}, ${hash})`,
    );
    return c.body(null, 204);
  })

  .post('/delete', async (c) => {
    const body = await readJson(c.req.raw, deleteAccountRequest);
    const { sql } = services(c.get('config'));
    const auth = identity(c);
    const { userId, person } = await confirmPerson(c, sql, auth, body);
    person.close();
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
        >`select * from api.list_sent(${session}, ${before}, ${PAGE})`,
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
