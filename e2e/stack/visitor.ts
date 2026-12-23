import { randomUUID } from 'node:crypto';
import {
  createVault,
  fromBase64Url,
  generateRecoveryKey,
  passwordKeys,
  randomBytes,
  recoveryKeys,
  toBase64Url,
  type Vault,
} from '@sealhand/crypto';
import { errorBody, type PasswordSettings, type VaultResponse } from '@sealhand/shared';
import { inject } from 'vitest';
import { setting } from './settings.ts';

const MAIL = `${setting('MAILPIT_URL')}/api/v1`;
let nextAddress = Math.floor(Math.random() * 60_000);

/** One browser: keeps its own cookies and network address. */
export class Visitor {
  cookie = '';
  address = `10.9.${(nextAddress >> 8) & 255}.${nextAddress++ & 255}`;

  async call(method: string, path: string, json?: unknown): Promise<Response> {
    const response = await fetch(inject('api') + path, {
      method,
      headers: {
        origin: 'http://localhost:5173',
        'cf-connecting-ip': this.address,
        ...(this.cookie && { cookie: this.cookie }),
        ...(json !== undefined && { 'content-type': 'application/json' }),
      },
      body: json === undefined ? null : JSON.stringify(json),
    });
    for (const line of response.headers.getSetCookie()) {
      const pair = line.split(';')[0] ?? '';
      this.cookie = pair.endsWith('=') ? '' : pair;
    }
    return response;
  }

  /** The error code, or null when the call succeeded. */
  async failure(method: string, path: string, json?: unknown): Promise<string | null> {
    const response = await this.call(method, path, json);
    if (response.ok) return null;
    return errorBody.parse(await response.json()).error.code;
  }

  async must<T>(method: string, path: string, json?: unknown): Promise<T> {
    const response = await this.call(method, path, json);
    const text = await response.text();
    if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${text}`);
    return (text ? JSON.parse(text) : undefined) as T;
  }

  async verifyEmail(email: string): Promise<{ hasAccount: boolean }> {
    await this.must('POST', '/account/code', { email });
    return this.must('POST', '/account/code/verify', { email, code: await emailedCode(email) });
  }

  async authSecret(email: string, password: string): Promise<string> {
    const settings = await this.must<PasswordSettings>('POST', '/account/sign-in/settings', {
      email,
    });
    return (await passwordKeys(password, fromBase64Url(settings.salt))).authSecret;
  }

  async signIn(email: string, password: string): Promise<VaultResponse> {
    const authSecret = await this.authSecret(email, password);
    return this.must('POST', '/account/sign-in', { email, authSecret });
  }
}

export async function emailedCode(email: string): Promise<string> {
  for (let attempt = 0; attempt < 40; attempt++) {
    const query = new URLSearchParams({ query: `to:"${email}"` });
    const found = (await (await fetch(`${MAIL}/search?${query}`)).json()) as {
      messages: { ID: string }[];
    };
    const id = found.messages[0]?.ID;
    if (id) {
      const message = (await (await fetch(`${MAIL}/message/${id}`)).json()) as { Text: string };
      await fetch(`${MAIL}/messages`, {
        method: 'DELETE',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ IDs: [id] }),
      });
      const code = /\b\d{8}\b/.exec(message.Text)?.[0];
      if (!code) throw new Error('No code in the email');
      return code;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`No email arrived for ${email}`);
}

export interface Person {
  email: string;
  password: string;
  recoveryKey: string;
  accountRef: string;
  vault: Vault;
}

export async function newPassword(
  password: string,
  seal: (wrapKey: Vault['key']) => Promise<Uint8Array>,
) {
  const salt = randomBytes(16);
  const { authSecret, wrapKey } = await passwordKeys(password, salt);
  return {
    authSecret,
    settings: { salt: toBase64Url(salt), memory: 65536, iterations: 3 },
    sealedByPassword: toBase64Url(await seal(wrapKey)),
  };
}

export async function accountRequest(email: string, password: string) {
  const accountRef = toBase64Url(randomBytes(16));
  const recoveryKey = await generateRecoveryKey();
  const recovery = await recoveryKeys(recoveryKey);
  const salt = randomBytes(16);
  const { authSecret, wrapKey } = await passwordKeys(password, salt);
  const { vault, sealed } = await createVault(accountRef, wrapKey, recovery.wrapKey);
  const person: Person = { email, password, recoveryKey, accountRef, vault };
  const request = {
    email,
    accountRef,
    password: {
      authSecret,
      settings: { salt: toBase64Url(salt), memory: 65536, iterations: 3 },
      sealedByPassword: toBase64Url(sealed.byPassword),
    },
    sealedByRecovery: toBase64Url(sealed.byRecovery),
    recoveryToken: recovery.recoveryToken,
    sealedIdentity: toBase64Url(sealed.identity),
    sealedSigningKey: toBase64Url(sealed.signingKey),
    recipient: vault.keys.recipient,
    signingPublicKey: toBase64Url(vault.signing.publicKey),
  };
  return { person, request };
}

export const newEmail = (): string => `${randomUUID()}@example.test`;

export async function signUp(
  visitor: Visitor,
  password = 'correct horse battery',
): Promise<Person> {
  const email = newEmail();
  await visitor.verifyEmail(email);
  const { person, request } = await accountRequest(email, password);
  await visitor.must('POST', '/account', request);
  return person;
}
