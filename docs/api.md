# API

For the site and its browser extension. It may change without notice and is not offered to other programs
yet. The exact shape of every request and answer is in `packages/shared/src`.

## Rules for every request

- Same address as the site. Every request that changes something needs an `Origin` header with it. The only
  exception is the browser extension, described below.
- JSON bodies up to 64 KiB, and file parts of up to 5 MiB. Binary values are base64url without padding.
- Accounts use a cookie that scripts cannot read. Links use a token in `Authorization: Bearer`.
- Errors look like this, and `Retry-After` says when to try again:

```json
{ "error": { "code": "gone", "message": "This link has expired…", "requestId": "…" } }
```

All codes are in `packages/shared/src/errors.ts`. Limits per network and hour are in
`apps/api/src/guard.ts`.

## Requests from the browser extension

The header `Sealhand-Extension: 1` replaces the `Origin` rule, for the requests under "Files" only, and only
without cookies. The number is the version of these requests, and any other is refused with `outdated`.

The header does not prove who is calling. It shows that no other website is: a browser asks the API before
a website may send it, and the API never agrees. All limits stay the same. Installed extensions update late,
so version 1 must keep working for as long as it is accepted.

## Files

| Request                         | Does                                                |
| ------------------------------- | --------------------------------------------------- |
| `POST /api/shares`              | Reserves space for a new file                       |
| `PUT /api/shares/:id/parts/:n`  | Uploads one encrypted part. Safe to repeat          |
| `POST /api/shares/:id/complete` | Makes the link work                                 |
| `POST /api/shares/:id/peek`     | Says what a link is, without using it up            |
| `POST /api/shares/:id/open`     | Counts an opening, gives the sealed key and a token |
| `GET /api/shares/:id/parts/:n`  | Downloads one part with that token                  |
| `POST /api/shares/:id/receipt`  | Adds the signed receipt of an opening to the log    |
| `POST /api/shares/:id/report`   | Reports a harmful file                              |
| `GET /api/shares/:id/status`    | Says what became of it, for whoever made it         |
| `DELETE /api/shares/:id`        | Stops a link, for whoever made it                   |

## Accounts

| Request                                           | Does                                                  |
| ------------------------------------------------- | ----------------------------------------------------- |
| `POST /api/account/code`, `/code/verify`          | Sends and checks a code by email                      |
| `GET /api/account/code`                           | The address confirmed in this browser, for 15 minutes |
| `POST /api/account`                               | Makes an account, after a code                        |
| `POST /api/account/sign-in/settings`              | Password settings. Unknown addresses get some too     |
| `POST /api/account/sign-in`, `/sign-out`          | Starts and ends a session                             |
| `POST /api/account/recover`, `/reset-password`    | Uses the recovery key, after a code                   |
| `GET /api/account`, `/vault`, `/overview`         | Who is signed in, their sealed keys, and counts       |
| `POST /api/account/active`                        | Says that the person is still there                   |
| `PUT /api/account/profile`                        | Saves the sealed name and country                     |
| `POST /api/account/authenticator`, `/confirm`     | Starts and finishes setting up an app                 |
| `POST …/authenticator/backup-codes`, `/remove`    | New backup codes, or switching the app off            |
| `POST /api/account/email`                         | Changes the address, after a code sent to it          |
| `POST /api/account/password`, `/recovery-key`     | Changes them. Needs the password again, see below     |
| `POST /api/account/delete`                        | Deletes everything. Needs the password again          |
| `GET`, `POST /api/account/legal`                  | Terms still to be agreed to, and agreeing             |
| `GET /api/account/shares`, `/shares/:id/receipts` | Sent files and their receipts                         |
| `DELETE /api/account/shares/:id`                  | Stops one of them                                     |
| `GET`, `PUT`, `DELETE /api/account/inbox`         | The personal inbox link                               |
| `GET /api/account/inbox/items`                    | Files in it, and what arrived in 180 days             |
| `POST /api/account/inbox/items/:id/open`          | Gives a token to download one                         |
| `DELETE /api/account/inbox/items/:id`             | Deletes one                                           |
| `DELETE /api/account/inbox/history/:id`           | Takes its entry out of the history                    |
| `GET`, `POST /api/account/sent-notes`, `DELETE …` | Sealed list of what was sent to other inboxes         |
| `GET`, `POST /api/account/payees`, `DELETE …/:id` | Payees the user confirmed, sealed                     |

With an authenticator app set up, signing in, recovering, and every request that needs the password again also
need its current code or a backup code. A missing one is refused with `second_factor_needed`. A session ends
after 17 minutes without `active`.

## Reviewing a report

For the operator, with the link from a report email.

| Request                    | Does                                                  |
| -------------------------- | ----------------------------------------------------- |
| `POST /api/review/start`   | Uses the link up and starts one review of one hour    |
| `POST /api/review/renew`   | Emails the operator a new link if that review ran out |
| `GET /api/review`          | The reports and what is known about the file          |
| `GET /api/review/parts/:n` | The held copy, once                                   |
| `POST /api/review/opened`  | Says that it was opened, which a block needs          |
| `POST /api/review/decide`  | Dismisses, takes down, or takes down and blocks       |

## Open to everyone

| Request                         | Does                                         |
| ------------------------------- | -------------------------------------------- |
| `GET /api/health`               | Says that the Worker runs                    |
| `GET /api/inboxes/:id`          | Public key of an inbox                       |
| `POST /api/inboxes/:id/items`   | Reserves space for a file to it              |
| `GET /api/receipts/checkpoints` | Published heads of the receipt log           |
| `GET /api/receipts/log`         | Its entries, so that anyone can recompute it |
