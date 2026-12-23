# Running Sealhand

**Nothing is live yet.** Steps marked "not tried" need the real accounts and have only been prepared.

## Keys for a live site

They go into `.env.production` in the project's main folder. `pnpm live:check` makes that file with empty
values, and later says what is missing or looks wrong. It never shows a value or sends one anywhere.

**Supabase**

1. Make a project at [supabase.com](https://supabase.com/dashboard). Let it **generate the database password**
   and copy it, since it is not shown again. Its region is where all data will be, and cannot be changed later.
2. `SUPABASE_URL`: `https://`, the project's reference, `.supabase.co`. **Connect** shows it.
3. `SUPABASE_SECRET_KEY`: **Settings > API Keys**, a **secret** key. Not the publishable or the old
   `service_role` one.
4. `ADMIN_DATABASE_URL`: **Connect > Session pooler**. Put the password in place of the placeholder.
5. `SUPABASE_ACCESS_TOKEN`: **Account > Access Tokens**, with a short expiry. Only the set-up needs it. Delete it
   in Supabase afterwards.

**Brevo**

1. Make an account at [brevo.com](https://www.brevo.com).
2. `EMAIL_SENDER`: add the address under **Senders** and confirm it with the email Brevo sends.
3. `BREVO_SMTP_LOGIN` and `BREVO_SMTP_KEY`: **SMTP & API > SMTP**. Generate an SMTP key. An API key does not work.

**What keeps them safe**

- Git ignores the file, a scan for secrets runs before each commit, and only your user can read the file.
- It is outside `apps/web` and `apps/api`, so neither the site's build nor the Worker's reads it.
- Keep a copy in a password manager. `HASH_KEY` is made on your computer and exists nowhere else.
- Do not paste values into chats, issues or commands, which are kept in histories.

## Setting up a live site (not tried)

You need the keys above and a Cloudflare account.

1. **Placeholders.** Fill in `apps/web/src/content/site.ts`. `pnpm release:check` lists what is missing.
2. **Database.** Link the Supabase CLI to the project and run `supabase db push`. Then give the restricted
   login the `API_DATABASE_PASSWORD` from `.env.production`.
3. **Supabase settings** must match `supabase/config.toml`: data API off, codes of 8 digits that last 15
   minutes, a minimum password length of 32, and the email texts in `supabase/templates`. The exception is `max_frequency`: one second is for tests, so keep Supabase's default of a minute. Set Brevo there too
   (`smtp-relay.brevo.com`, port 587) and raise the limit for emails, which starts at a few per hour.
4. **Database connection.** Create a Hyperdrive configuration with the `sealhand_api` login and **caching
   switched off**, since the rules must see the latest data. Put its id in `apps/api/wrangler.jsonc`.
5. **Settings.** `APP_ENV`, `APP_ORIGIN` and `SUPABASE_URL` in `wrangler.jsonc`. The Worker refuses to start with
   development settings on a live address.
6. **Secrets.** `wrangler secret put SUPABASE_SECRET_KEY` and `wrangler secret put HASH_KEY`. Keep a copy of
   `HASH_KEY` offline: **without it, nobody can sign in again**, even with a complete backup.
7. **Deploy.** `pnpm check && pnpm --filter @sealhand/api exec wrangler deploy`, then
   `pnpm site:check https://the-address`.

## Updating

Database first, then the Worker. Migrations only add, so the running version keeps working in between. To go
back, use `wrangler rollback`. The database stays as it is.

## Backups

```bash
age-keygen -o backup-key.txt          # once. Keep it offline, not next to the backups
scripts/backup.sh age1… 2026-12-23.age
```

A backup holds accounts, sealed keys, records and the receipt log, encrypted for that key. It leaves out
sessions, and files, which last a week at most. The free Supabase plan makes no backups that we could find, so
run this on a schedule from a computer you control.

To restore, make a new project with all migrations, set `ADMIN_DATABASE_URL` to it, and run:

```bash
scripts/restore.sh backup-key.txt 2026-12-23.age
```

It works only on a database without accounts, and saves everything or nothing. Give the Worker the same
`HASH_KEY` as before. Links to files sent before then no longer work, unless the old storage is still there.

`supabase/tests/backup.test.ts` makes a backup, restores it and compares every row. Restoring a hosted project
has not been tried.

## Looking after it

The Worker runs a job every 15 minutes. It deletes expired files, forgets unfinished sign-ups, clears old
counters and publishes a checkpoint of the receipt log.

| Look at                             | Why                                              |
| ----------------------------------- | ------------------------------------------------ |
| `pnpm moderate reports`, every day  | Nobody is notified of a report                   |
| `cleanup_failed` in the log         | Files are not being deleted                      |
| `request_failed`, `unhandled_error` | Something is broken. The log has the request id  |
| Storage and traffic in Supabase     | New files stop when the shared budget is used up |
| `GET /api/health` from outside      | Shows that the Worker runs, not the database     |

## When something is wrong

| What people see                    | Likely cause                                       | Do this                                                                  |
| ---------------------------------- | -------------------------------------------------- | ------------------------------------------------------------------------ |
| "We are having trouble right now"  | Supabase is down or paused                         | Look at its status and resume the project                                |
| "Our storage is full right now"    | 900 MB in use, or the traffic budget is spent      | Wait for files to expire. Check the log for `cleanup_failed`             |
| No emails arrive                   | The SMTP service's daily limit, or the spam folder | Look at the service's own log                                            |
| "Something went wrong on our side" | A mistake in the last update                       | `wrangler rollback`, then search the log for the request id              |
| A leaked secret key                | It was copied somewhere                            | Make a new one in Supabase, `wrangler secret put` it, delete the old one |
| A leaked `HASH_KEY`                | Same                                               | Do not change it. It hides addresses but opens nothing                   |

How to handle reports: [security-review.md](security-review.md#handling-reports). How to change public or legal
texts: [publishing.md](publishing.md).
