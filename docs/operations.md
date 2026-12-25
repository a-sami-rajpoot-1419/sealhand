# Running Sealhand

The live site is <https://sealhand.abdulsamibinanwar.workers.dev>. **A change that reaches `main` goes online by
itself** once every check has passed.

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
3. `BREVO_SMTP_LOGIN` and `BREVO_SMTP_KEY`: **SMTP & API > SMTP**. Generate an SMTP key. An API key does not work here.
4. `BREVO_API_KEY`: **SMTP & API > API Keys & MCP > Generate API key**, with **Restricted** access and only **Transactional email** set to **All**, the lowest level that can send. Brevo turns a key off after 90 days without a call, and can turn it on again. It is shown once and starts with
   `xkeysib-`. The Worker uses it to email you each report. Without it, reports only wait in the database.

**What keeps them safe**

- Git ignores the file, a scan for secrets runs before each commit, and only your user can read the file.
- It is outside `apps/web` and `apps/api`, so neither the site's build nor the Worker's reads it.
- Keep a copy in a password manager. `HASH_KEY` is made on your computer and exists nowhere else.
- Do not paste values into chats, issues or commands, which are kept in histories.

## Setting up a live site

You need the keys above, and a Cloudflare account with a `workers.dev` name.

1. **Names.** Set the address and the operator in `apps/web/src/content/site.ts`, and the address in
   `apps/api/wrangler.jsonc` and `supabase/live.ts`. `pnpm release:check` lists what is missing.
2. **Database.** `supabase db push --remote=<project reference>`, with `SUPABASE_ACCESS_TOKEN` and
   `SUPABASE_DB_PASSWORD` in the environment. Try it with `--dry-run` first.
3. **Everything else.** `pnpm --filter @sealhand/api exec wrangler login`, then `pnpm live:setup`. It changes:
   - Supabase: the email service and text, codes of 15 minutes, authenticator apps, limits per visitor,
     encrypted connections only, and the public data API off;
   - the database password of the restricted `sealhand_api` login;
   - Cloudflare: a Hyperdrive connection that checks the database's certificate and never caches, and the
     Worker's secrets.
4. Put the id it prints into `apps/api/wrangler.jsonc`.
5. **GitHub.** Under **Settings > Environments > production**, limited to the branch `main`:
   - secret `CLOUDFLARE_API_TOKEN`: an account API token with the **Editor** role for this one Worker;
   - secret `ADMIN_DATABASE_URL`: the same as in `.env.production`, to apply migrations;
   - variable `CLOUDFLARE_ACCOUNT_ID`.
6. Delete the Supabase access token. Only this set-up needs it.

Keep a copy of `HASH_KEY` offline: **without it, nobody can sign in again**, even with a complete backup.

## Updating

Merge a pull request into `main`. Two rules under **Settings > Rules** guard it:

- **main** has no exceptions: only pull requests, the check `passed` must be green, no force-push or deletion.
- **review** asks for the owner's approval of the latest version. Only an admin can merge without it, because
  GitHub does not let people approve their own work.

People without write access also need approval before their pull requests run any check. Someone who is added
as a collaborator does not, but still needs the owner's approval to merge.

A third rule, **release tags**, has no exceptions either: a tag that starts with `v` cannot be moved or deleted.
The files of a published release cannot be changed. To correct a version, publish a new one.

The last job in [ci.yml](../.github/workflows/ci.yml) waits for all checks, then:

1. applies new migrations. They only add, so the version that is online keeps working;
2. puts the site and the API online together;
3. checks pages, API, database and refusals, and that every file served matches the source;
4. goes back to the version before if any of that fails. The database stays as it is.

By hand: `pnpm --filter @sealhand/api exec wrangler rollback --env production`.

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

| Look at                              | Why                                                  |
| ------------------------------------ | ---------------------------------------------------- |
| `pnpm live:moderate reports`, weekly | The email about a report can fail or land in spam    |
| `email_failed`, `email_not_set_up`   | You were not told about a report                     |
| `cleanup_failed` in the log          | Files are not being deleted                          |
| `request_failed`, `unhandled_error`  | Something is broken. The log has the request id      |
| Storage and traffic in Supabase      | New files stop when the shared budget is used up     |
| The **Watch** workflow on GitHub     | Asks the site every hour, and emails you if it fails |

## When something is wrong

| What people see                    | Likely cause                                       | Do this                                                                  |
| ---------------------------------- | -------------------------------------------------- | ------------------------------------------------------------------------ |
| "We are having trouble right now"  | Supabase is down or paused                         | Look at its status and resume the project                                |
| "Our storage is full right now"    | 900 MB in use, or the traffic budget is spent      | Wait for files to expire. Check the log for `cleanup_failed`             |
| No emails arrive                   | The SMTP service's daily limit, or the spam folder | Look at Brevo under Transactional, Logs, then at Supabase's Auth logs    |
| "Something went wrong on our side" | A mistake in the last update                       | `wrangler rollback`, then search the log for the request id              |
| A leaked secret key                | It was copied somewhere                            | Make a new one in Supabase, `wrangler secret put` it, delete the old one |
| A leaked `HASH_KEY`                | Same                                               | Do not change it. It hides addresses but opens nothing                   |

How to handle reports: [security-review.md](security-review.md#handling-reports). How to change public or legal
texts: [publishing.md](publishing.md).
