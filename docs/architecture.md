# Architecture

```
Browser    React interface, and a worker that does all encryption
   |       same address, one session cookie
Worker     Cloudflare: serves the site, and the API under /api
   |       a login that can only call named functions
Supabase   Postgres, sign-in (Auth) and private storage (ciphertext only)
```

The site and the API are one deployment, so they cannot be different versions of each other for long.

## Who knows what

| Part          | Sees                                                                    | Never sees                                     |
| ------------- | ----------------------------------------------------------------------- | ---------------------------------------------- |
| Browser       | Everything of its own user                                              | Anyone else's keys                             |
| Worker        | Encrypted sizes, times, network address and email address while in use  | File contents and names, keys, typed passwords |
| Database      | Ciphertext of small secrets, hashes of tokens, keyed hashes of networks | Email addresses in our own tables, tokens      |
| Supabase Auth | Email addresses, and a hash of a value derived from the password        | The typed password                             |
| Storage       | Encrypted parts of up to 5 MiB                                          | Names, or whose file it is                     |

## Sending a file

1. The browser makes a key pair and a link secret, encrypts the file and seals its key.
   [crypto-spec.md](crypto-spec.md) has the details.
2. `POST /api/shares` reserves the space. The database refuses it when a limit or the total is reached.
3. The parts are uploaded. A failed part is tried again, so a dropped connection costs one part at most.
4. `POST /api/shares/:id/complete` makes the link work.

## Opening a link

1. The page asks what the link is (`peek`). Nothing is used up, so previews in chat programs do no harm.
2. When the person presses the button, `open` counts one opening and returns the sealed key and a
   short-lived token.
3. The parts are downloaded with that token, which also allows an interrupted download to continue.
4. The browser decrypts, checks size and hash, and sends a signed receipt if the sender asked for one.

One row lock decides each opening, so 50 people pressing at once on a one-time link give one success.

## Database rules

- Tables are in the private schema `app`. The API's login has no right to read or write any of them.
- It may run functions in the schema `api`. Each has typed parameters and a fixed `search_path`.
- Those functions belong to a role that cannot log in, and row-level security also applies to it.
- Account functions take the session's hash and look up the user themselves.
- Supabase's own data API is switched off.

## Choices, and what they cost

| Choice                                   | Why                                              | Cost                                               |
| ---------------------------------------- | ------------------------------------------------ | -------------------------------------------------- |
| The standard age format                  | People can open files without us                 | Slower than the browser's built-in AES             |
| Post-quantum hybrid keys                 | Files copied today stay closed later             | About 2 KB for each file and key                   |
| Rules inside the database                | A mistake in the API cannot skip them            | More SQL, and tests that need a real Postgres      |
| One worker for site and API              | One address, one deployment, no cross-site calls | Both share the free plan's limits                  |
| Files wait whole in the browser's memory | Works the same in every browser                  | Fine at 50 MB, but larger limits would need change |
| Accounts stay unlocked only while open   | Nothing secret is stored in the browser          | The password is needed after a reload              |

## Where things are

| Path              | What it holds                                                  |
| ----------------- | -------------------------------------------------------------- |
| `apps/web`        | Interface, public texts and the step that writes pages as HTML |
| `apps/api`        | Worker: routes, limits, and access to database and storage     |
| `packages/crypto` | Everything cryptographic, with no interface or network code    |
| `packages/shared` | Error codes, limits and the shape of every request             |
| `supabase`        | Migrations, their tests and the moderation command             |
| `e2e`, `bench`    | Whole-system tests, and measurements                           |
