# Security review

Reviewed on 23 December 2026 by the project itself, before the first release. **No outside party has
audited Sealhand.** Scope: the API, database, browser code, content policy, dependencies and build. How
the encryption works, and its own limits, are in [crypto-spec.md](crypto-spec.md).

**Open findings: none critical, high or medium.** The low ones, and the risks that cannot be removed, are
listed under [Accepted](#accepted).

## Found and fixed

| Severity | Finding                                                                                                                              | Fix                                                                                                                                         | Checked by                               |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| High     | One link could be downloaded without limit for 30 minutes, which could use up everyone's monthly traffic.                            | Each opening gets five copies plus 20 MB, each network 500 MB a day.                                                                        | `supabase/tests/hardening.test.ts`       |
| Medium   | A wrong password was refused in 31 ms for an unknown address and in 105 ms for a member, so anyone could test who has an account.    | Failed sign-ins and codes are answered at a fixed moment.                                                                                   | `e2e/stack/protection.test.ts`           |
| Medium   | A part that finished uploading after its file was cleaned up stayed in storage for ever, counted nowhere.                            | The part is deleted when its file is gone.                                                                                                  | `apps/api/test/db/shares.test.ts`        |
| Medium   | Sends without an account could fill all of the shared storage and stop people who have one.                                          | They share 600 MB of the 900 MB.                                                                                                            | `supabase/tests/hardening.test.ts`       |
| Medium   | Cleanup freed 15 files per run, fewer than one sender with several networks could create.                                            | 90 per run, in one storage request.                                                                                                         | `apps/api/test/db/shares.test.ts`        |
| Medium   | The site had no content policy, so one injected script could have read keys.                                                         | Only our own files run or are contacted. The one inline script, which sets the colours, is allowed by its hash. No frames from other sites. | `e2e/browser/protection.spec.ts`         |
| Medium   | The host's automatic log line per request would have held visitors' addresses and file ids.                                          | That line is switched off. Our own logs hold neither.                                                                                       | Configuration only, until it is live     |
| Medium   | Harmful files could not be reported or removed, and their senders not blocked.                                                       | Report form, moderation command and blocks.                                                                                                 | `hardening.test.ts`, browser tests       |
| Low      | Asking for a code stored any address that was typed in, for ever.                                                                    | Addresses that never became accounts are deleted after a day.                                                                               | `supabase/tests/hardening.test.ts`       |
| Low      | Text that no bytes encode to crashed a request, or was reported as an outage and tried again.                                        | Refused as a bad request.                                                                                                                   | `apps/api/test/db/fuzz.test.ts`          |
| Low      | A database without free connections was reported as our mistake, so browsers did not try again.                                      | Reported as temporary.                                                                                                                      | `apps/api/test/db/shares.test.ts`        |
| Low      | Storage or sign-in that never answered left visitors waiting without end.                                                            | Time limits on the server and in the browser.                                                                                               | `outages.test.ts`, browser tests         |
| Low      | If saving a new password failed half way, only the recovery key could open the account.                                              | The second half is tried three times. A longer outage still needs the recovery key.                                                         | `apps/api/test/unit/outages.test.ts`     |
| Low      | A browser that restarted the download helper at the wrong moment ended the download.                                                 | The helper asks for the file when it is needed.                                                                                             | `e2e/browser/local.spec.ts`              |
| Low      | A live site started with development settings would have used a weaker cookie.                                                       | It refuses to start.                                                                                                                        | `apps/api/test/unit/app.test.ts`         |
| Medium   | All visitors would have shared Supabase's sign-in limits, so one person could have stopped everybody from signing in.                | Each visitor's address is passed on, and Supabase is told to use it.                                                                        | Setting read back from the live project  |
| Medium   | A second change on `main` would have stopped a deployment, perhaps in the middle of a database update.                               | Runs on `main` are never cancelled.                                                                                                         | Configuration only                       |
| Low      | The host also answers plain http. Browsers that do not know that .dev addresses are always secure stayed there, where nothing works. | The page moves itself to https, which then tells the browser to stay there.                                                                 | Opened in WebKit, which has no such list |

## Looked at, nothing found

- **SQL injection:** every query calls a named function with typed parameters. The API's login cannot read
  or write a table.
- **Reaching someone else's data:** account functions start from the session, never from a user id in the
  request.
- **Requests forged by another site:** writes need our own `Origin`, cookies are `SameSite=Strict` and
  invisible to scripts. The browser extension may write to file links only, with a header that websites
  cannot send, and never with a cookie.
- **Script in names and messages:** shown as text only. Lint refuses raw HTML.
- **Damaged or hostile files:** 100 random single-byte changes were all caught, and a file that demands
  endless password hashing is refused at once.
- **Prompt injection:** nothing here uses AI. If that changes, a model must only ever receive text that the
  user chose to send it, and its output must never decide what someone may open.

- **Skipping the second step:** signing in, recovering and all sensitive changes check it on the server. Wrong
  codes are limited per account and per network, and a backup code works once even when used twice at once.
- **Using a review link twice, or for another file:** both are refused in the database, and tested.

## Accepted

| Severity | Risk                                                                                                                          | Why it stays                                                                                                               |
| -------- | ----------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Low      | Hono is one version behind an advisory (GHSA-fchq-xxfc-3c5m).                                                                 | It is about AWS Lambda, which we do not use. New releases wait 14 days here, so the update is due after 26 December 2026.  |
| Low      | The password settings shown for an address change when a member changes their password, and never change for an invented one. | Someone would have to watch an address for a long time to learn only that it has an account.                               |
| Low      | If the server stops in the moment between storing a late part and deleting it, the part stays.                                | It needs two rare events together and costs at most 5 MB.                                                                  |
| Limit    | Someone with many networks can still use up the free storage, traffic, 300 emails or 100,000 requests a day.                  | Per-network limits make it slower. Only paid capacity removes it. The site then says that it is full.                      |
| Limit    | A blocked sender can come back with another network or address.                                                               | There is no way to know who someone is without asking for much more personal data.                                         |
| Limit    | We cannot scan sealed files. A report can be checked only when the reporter shares the key of that file.                      | The point of the product is that we cannot look inside.                                                                    |
| Limit    | Someone who has a link with a password can end it with 20 wrong tries.                                                        | They could open it without the password otherwise. The sender sees why it ended and sends a new link.                      |
| Limit    | The site cannot be reached on some networks that block Encrypted Client Hello, which `workers.dev` always uses.               | It cannot be switched off there. After a first visit the public pages open anyway. An own domain would solve it.           |
| Limit    | A hacked server could send altered code that steals keys.                                                                     | Published hashes let anyone check the site, and saved files open without us. Neither protects a person who does not check. |

On the hosted database, checked on 23 December 2026: all 18 tables refuse the Worker's own login, connections
without encryption are refused, and the public data API is off. Cloudflare checks the database's certificate.

Not checked yet: processing time on Cloudflare, and what the host really logs.

## Handling reports

Each report is emailed to the operator: the reason, what the reporter wrote, their address if they left one,
the size, date and state of the file, and a link to **/review**. That page shows the same, opens the file if its key was
shared, and offers three decisions: dismiss, take down, or take down and block.

- The link's code is after the `#`, so it is in no server log. The database stores only its hash.
- It works once. Only the browser that started the review can go on, for one hour. If the hour ends
  without a decision, the page can send a new link, only to the operator's own address.
- It reaches one file. The person reviewing pastes `REPORT_KEY` into the page, which keeps it in memory and
  never sends it. A link alone opens nothing.
- The file can be opened once, also when its own link is used up. The start of a text is shown. Anything else can
  only be saved, with the ending `.suspect`.
- What a reporter wrote is shown as plain text, in the email marked with `>`.

The same from the operator's computer, for example when an email got lost:

```bash
pnpm live:moderate reports
pnpm live:moderate link <link or id>
pnpm live:moderate open <link or id>
pnpm live:moderate takedown <link or id>
pnpm live:moderate block <link or id>
pnpm live:moderate dismiss <link or id>
pnpm live:moderate blocks
pnpm live:moderate unblock <id>
```

1. **Read** the report. It says whether the reporter shared the key of the file.
2. **Open** it if there is a key. The command decrypts the file into `~/sealhand-review` with the ending
   `.suspect`, so that nothing runs by accident. Treat it as dangerous: do not open programs or documents
   outside a virtual machine. Delete it afterwards.
3. **Take it down** if it breaks the rules, which stops the file at once and blocks nobody. Without a key this
   rests on what the reporter wrote, so it needs a good reason.
4. **Block** the sender only if you saw the file yourself. The command refuses anything else. A block lasts 7
   days, then 30 days, and from the third time a year for an account. Networks are never blocked for more than
   30 days, because addresses move on to other people.
5. **Dismiss** a report that does not hold up. The key is deleted.

A shared key is sealed to `REPORT_RECIPIENT` in `packages/shared/src/reports.ts`. Only `REPORT_KEY` in
`.env.production` opens it, and that never goes to the server, so a copy of the database opens no file. The
locked file is held for at most 7 days for the check, even if its link ends, and all held files together use at
most 100 MB. Blocks are stored as keyed hashes. Reports are deleted after 180 days.

Someone who was blocked by mistake writes to the public address, and `unblock` ends it.

There is no admin account. The command needs `.env.production`, on the operator's own computer.

## Checking a live site

The same source always builds the same files:

```bash
pnpm install && pnpm build
pnpm site:check https://sealhand.abdulsamibinanwar.workers.dev
```
