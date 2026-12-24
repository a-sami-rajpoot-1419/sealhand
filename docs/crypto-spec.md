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
- After 20 wrong passwords in a row it ends the link for good.

## Texts

A text is sent as a file of the type `application/vnd.sealhand.text`, up to 256 KiB of UTF-8. The page shows it
as plain characters, never as markup. Anything that is not valid UTF-8 or too long is saved as a file.

## Reports with a key

Someone who has opened a file may choose to share its key with the person who checks reports. Their browser
encrypts the share id and the age key of that one file, as an age file, to the public key `REPORT_RECIPIENT`.
The private half is only on the operator's computer. On opening, the share id must match, so a key cannot be
moved to another report.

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

The person's name and country, and the list of what they sent to other inboxes, are sealed with the vault key
as well, each under its own label.

Passwords are normalised to Unicode NFKC. The browser refuses hashing settings weaker than the table
above, so a hostile server cannot ask for an easily cracked login value.

The **recovery key** is 20 random bytes and a 5-byte checksum in Crockford base32. Its login token is
`derive(bytes, "recovery/auth")` and its wrap key is `derive(bytes, "recovery/wrap")`.

**If the password and the recovery key are both lost, the data cannot be recovered by anyone.**

**Authenticator apps** protect signing in, not the encryption: they use TOTP (RFC 6238), checked by Supabase
Auth, whose server has to know the shared secret. The ten backup codes have 50 random bits each. The server
stores only `HMAC-SHA-256` of them, and each works once.

## Signatures

Signed bytes are `len(p) || p || len(payload) || payload`, where `p` is `"sealhand/v1/sign/"` plus
`payment` or `receipt`, and lengths are 4-byte big-endian. A receipt can never pass as payment details.

- **Receipts** use a key derived from the share's age key: `derive(age key, "receipt/sign")`. It proves
  that someone able to decrypt the file signed. The sender also holds that key, so a receipt does not
  prove _who_ opened it, and it cannot settle a dispute against the sender.
- **Confirmation words** are the first 66 bits of `Argon2id(len(k) || k || len(d) || d)`, with salt
  `"sealhand/v1/words"`, as six words from the BIP-39 English list. `k` is the signer's public key and
  `d` the signed details.

## Inbox

`https://<site>/to/<inbox id>#<fingerprint>`

`fingerprint = SHA-256(len(l) || l || len(k) || k)`, where `l` is `"sealhand/v1/inbox"` and `k` is the
owner's public age key as text. The sender's browser gets `k` from the server and refuses to continue
unless it matches the link. A server that swaps the key is caught, as long as the link itself arrived
unchanged.

Each file gets its own age key pair. That key, the file's id and the sender's name and message are
encrypted to the owner as a standard age file. The owner's browser checks that the id inside is the one
it asked for, so items cannot be exchanged. **The sender's name is only a claim.** Nobody checks it.

## Receipt log

A receipt is JSON naming the share, the SHA-256 of the encrypted file, the SHA-256 of the one-time token
for that opening, and the opener's clock. The server checks its signature, that it names this
file and this opening, and records it once for each opening.

```
entry = SHA-256(len(receipt) || receipt || len(signature) || signature || len(time) || time)
head  = SHA-256(previous head || entry)          the first previous head is 32 zero bytes
```

`time` is when the server recorded it, in milliseconds as 8 big-endian bytes. A **checkpoint** publishes
the head after a given entry. Entries and checkpoints are public and hold only hashes. A receipt file has
the receipt, the head before it and the entries up to its checkpoint, so anyone can recompute the path.

- The sender's browser keeps the file hash and the receipt key in its sealed notes, and checks every
  receipt against those. The server cannot swap them.
- The database role that adds entries has no right to change or delete them. Whoever runs the database
  could still rewrite it. That shows only to people who kept an earlier checkpoint.
- A missing receipt does not mean a file was not opened.

## Payment details

The details are JSON with the share id, the payee, the account and the time, signed with the sender's
account key and sent like any other file. The server cannot tell them from a file. The recipient's
browser refuses details that name another share, so a copy under a new link does not pass.

The details stay hidden until the recipient confirms the six words, or until they match an entry they
confirmed before. Confirmed entries hold the payee, account and signing key, sealed with the vault key.
The same payee with another account, or with another key, raises a warning.

Account numbers are checked for form only: IBAN and US routing check digits, the length of UK numbers,
and the checksums in Bitcoin and Ethereum addresses. **Nothing here proves who owns an account.** The
words help only if the recipient calls a number they already trust.

## Opening files without Sealhand

The recipient can save the encrypted file and its age key. `age -d -i <key file> -o <name> <file>.age`
opens it with age 1.3 or later.

## What this does not protect against

- **Altered site code.** Whoever controls the server could send code that leaks keys.
- **A compromised device or browser extension** on either side.
- **Size and timing.** The server sees the encrypted size, when a file was sent and opened, and network
  addresses while handling a request.
- **A link that leaks.** Without a password, whoever has the whole link can open the file.

## Checks

- `pnpm test` covers published HKDF and Argon2id vectors, frozen values recomputed with a second
  implementation, chunk-edge sizes, and altered, cut, reordered and swapped files.
- `pnpm test:e2e` covers forged, copied and changed payment details, a swapped inbox key, altered receipts
  and a rewritten log, in the real interface.
- `pnpm test:interop` opens our files with the official age tool, and its files with our code.
