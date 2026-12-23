const encoder = new TextEncoder();

/** For 256-bit random tokens. They cannot be guessed, so a fast hash is enough at rest. */
export async function hashToken(token: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(token)));
}

/** False for anything malformed too. */
export async function signatureMatches(
  publicKey: Uint8Array,
  signature: Uint8Array,
  message: Uint8Array,
): Promise<boolean> {
  try {
    const key = await crypto.subtle.importKey('raw', publicKey, 'Ed25519', false, ['verify']);
    return await crypto.subtle.verify('Ed25519', key, signature, message);
  } catch {
    // The runtime throws on a key that is not a valid point.
    return false;
  }
}

/** For guessable values such as network addresses, which a plain hash would not hide. */
export async function keyedHash(
  secret: string,
  purpose: string,
  value: string,
): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  return new Uint8Array(
    await crypto.subtle.sign('HMAC', key, encoder.encode(`${purpose}:${value}`)),
  );
}
