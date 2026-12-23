# Encryption specification, version 1

This describes exactly what the code in `packages/crypto` does. It combines standard primitives from
maintained libraries. The way they are combined has **not been audited by an outside party**.

## Building blocks

| Purpose          | Choice                                             | Library            |
| ---------------- | -------------------------------------------------- | ------------------ |
| File encryption  | age v1 format, ML-KEM-768 + X25519 hybrid keys     | `age-encryption`   |
| Small secrets    | AES-256-GCM with a random 96-bit nonce             | Browser Web Crypto |
| Password hashing | Argon2id, 64 MiB, 3 passes, 1 lane, 32-byte output | `hash-wasm`        |
| Key derivation   | HKDF-SHA256, empty salt                            | Browser Web Crypto |
| Signatures       | Ed25519, strict verification                       | `@noble/curves`    |
| Randomness       | `crypto.getRandomValues`                           | Browser            |

`derive(secret, purpose)` below means HKDF-SHA256 with `info = "sealhand/v1/" + purpose` and 32 bytes
of output. `a || b` means joining bytes.

A **sealed value** is `0x01 || nonce (12) || AES-256-GCM ciphertext and tag`. The additional data is
a text label naming where the value belongs, so it cannot be moved elsewhere and still open.

## Files

1. Each share gets its own new age key pair. Classical-only keys are refused in both directions.
2. The file is encrypted as a standard age file and streamed, never held in memory whole.
3. Its name, type, size and the SHA-256 of the encrypted file are encrypted as a second age file.

On opening, each 64 KiB chunk is authenticated before use. The total size and hash are checked at the
end, so everything written must be discarded if the stream reports an error.

## Links

`https://<site>/s/<share id>#<secret>`

The secret is 32 random bytes. Browsers do not send the part after `#` to servers.

```
root        = secret                                    without a password
root        = secret || Argon2id(password, salt)        with one
link token  = derive(secret, "link/holder")
access token= derive(root,   "link/access")
wrap key    = derive(root,   "link/wrap")
```

The share's age key is sealed with the wrap key. The server stores SHA-256 hashes of the two tokens.

- It releases the sealed key only for a correct access token.
- It counts a wrong password only if the link token is right, so someone without the link cannot lock
  it.
- It never has the secret, so it cannot test password guesses by itself.

## Files locked with only a password

For files that never leave the device, the output is a standard age file locked with a password
(scrypt, age's default cost of 2^18). It holds the content only, not the name or type. Any age tool can
open it.

## Accounts

```
master      = Argon2id(password, account salt)
login value = derive(master, "account/auth")     sent to the server in place of the password
wrap key    = derive(master, "account/wrap")     stays in the browser
```

A random 32-byte **vault key** seals the account's age key, signing key and private notes. The vault
key is stored sealed twice: once with the wrap key above and once with a key from the recovery key.
Changing a password re-seals only the vault key.

Passwords are normalised to Unicode NFKC. The browser refuses hashing settings weaker than the table
above, so a hostile server cannot ask for an easily cracked login value.

The **recovery key** is 20 random bytes and a 5-byte checksum in Crockford base32. Its login token is
`derive(bytes, "recovery/auth")` and its wrap key is `derive(bytes, "recovery/wrap")`.

**If the password and the recovery key are both lost, the data cannot be recovered by anyone.**

## Signatures

Signed bytes are `len(p) || p || len(payload) || payload`, where `p` is `"sealhand/v1/sign/"` plus
`payment` or `receipt`, and lengths are 4-byte big-endian. A receipt can never pass as payment details.

- **Receipts** use a key derived from the share's age key: `derive(age key, "receipt/sign")`. It proves
  that someone able to decrypt the file signed. The sender also holds that key, so a receipt does not
  prove _who_ opened it, and it cannot settle a dispute against the sender.
- **Confirmation words** are the first 66 bits of `Argon2id(len(k) || k || len(d) || d)`, with salt
  `"sealhand/v1/words"`, as six words from the BIP-39 English list. `k` is the signer's public key and
  `d` the signed details.

## What this does not protect against

- **Altered site code.** Whoever controls the server could send code that leaks keys.
- **A compromised device or browser extension** on either side.
- **Size and timing.** The server sees the encrypted size, when a file was sent and opened, and network
  addresses while handling a request.
- **A link that leaks.** Without a password, whoever has the whole link can open the file.

## Checks

- `pnpm test` covers published HKDF and Argon2id vectors, frozen values recomputed with a second
  implementation, chunk-edge sizes, and altered, cut, reordered and swapped files.
- `pnpm test:interop` opens our files with the official age tool, and its files with our code.
