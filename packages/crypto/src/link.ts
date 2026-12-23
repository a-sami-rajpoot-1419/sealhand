import { type Bytes, concat, fromBase64Url, fromUtf8, randomBytes, toBase64Url } from './bytes.ts';
import { CryptoError } from './errors.ts';
import { generateKeyPair, identityBytes, type KeyPair, keyPairFrom } from './file.ts';
import { deriveKey, hashPassword, type PasswordParams, SALT_BYTES } from './kdf.ts';
import { open, seal } from './wrap.ts';

const ID_BYTES = 16;
const SECRET_BYTES = 32;

export interface LinkPassword {
  readonly password: string;
  readonly salt: Bytes;
  readonly params?: PasswordParams;
}

export interface LinkTokens {
  /** Proves the caller holds the link. Needed before a password guess is even counted. */
  readonly linkToken: string;
  /** Proves the caller holds the link and, if there is one, the password. */
  readonly accessToken: string;
}

export interface NewLink {
  readonly shareId: string;
  readonly secret: Bytes;
  readonly tokens: LinkTokens;
  readonly keys: KeyPair;
  /** The file key, sealed. The server releases it only in exchange for `accessToken`. */
  readonly sealedIdentity: Bytes;
}

async function linkKeys(
  secret: Bytes,
  password?: LinkPassword,
): Promise<LinkTokens & { wrapKey: Bytes }> {
  const root = password
    ? concat(secret, await hashPassword(password.password, password.salt, password.params))
    : secret;
  const [link, access, wrapKey] = await Promise.all([
    deriveKey(secret, 'link/holder'),
    deriveKey(root, 'link/access'),
    deriveKey(root, 'link/wrap'),
  ]);
  return { linkToken: toBase64Url(link), accessToken: toBase64Url(access), wrapKey };
}

const context = (shareId: string): string => `sealhand/v1/share/${shareId}/identity`;

export async function createLink(password?: LinkPassword): Promise<NewLink> {
  const shareId = toBase64Url(randomBytes(ID_BYTES));
  const secret = randomBytes(SECRET_BYTES);
  const keys = await generateKeyPair();
  const { wrapKey, ...tokens } = await linkKeys(secret, password);
  const sealedIdentity = await seal(wrapKey, identityBytes(keys.identity), context(shareId));
  return { shareId, secret, tokens, keys, sealedIdentity };
}

export async function linkTokens(secret: Bytes, password?: LinkPassword): Promise<LinkTokens> {
  const { linkToken, accessToken } = await linkKeys(secret, password);
  return { linkToken, accessToken };
}

export async function openLink(
  shareId: string,
  secret: Bytes,
  sealedIdentity: Bytes,
  password?: LinkPassword,
): Promise<KeyPair> {
  const { wrapKey } = await linkKeys(secret, password);
  return keyPairFrom(fromUtf8(await open(wrapKey, sealedIdentity, context(shareId))));
}

export const newSalt = (): Bytes => randomBytes(SALT_BYTES);

/** The secret goes in the fragment, which browsers do not send to servers. */
export function formatLink(origin: string, shareId: string, secret: Bytes): string {
  return `${origin}/s/${shareId}#${toBase64Url(secret)}`;
}

export function parseSecret(fragment: string): Bytes {
  try {
    const secret = fromBase64Url(fragment.replace(/^#/, ''));
    if (secret.length === SECRET_BYTES) return secret;
  } catch {
    // Not base64url: reported below, without echoing the value.
  }
  throw new CryptoError('invalid_input', 'This link is incomplete');
}
