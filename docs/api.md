# API

For the site itself. It may change without notice and is not offered to other programs yet. The exact
shape of every request and answer is in `packages/shared/src`.

## Rules for every request

- Same address as the site. Every request that changes something needs an `Origin` header with it.
- JSON bodies up to 64 KiB, and file parts of up to 5 MiB. Binary values are base64url without padding.
- Accounts use a cookie that scripts cannot read. Links use a token in `Authorization: Bearer`.
- Errors look like this, and `Retry-After` says when to try again:

```json
{ "error": { "code": "gone", "message": "This link has expired…", "requestId": "…" } }
```

All codes are in `packages/shared/src/errors.ts`. Limits per network and hour are in
`apps/api/src/guard.ts`.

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

| Request                                           | Does                                              |
| ------------------------------------------------- | ------------------------------------------------- |
| `POST /api/account/code`, `/code/verify`          | Sends and checks a code by email                  |
| `POST /api/account`                               | Makes an account, after a code                    |
| `POST /api/account/sign-in/settings`              | Password settings. Unknown addresses get some too |
| `POST /api/account/sign-in`, `/sign-out`          | Starts and ends a session                         |
| `POST /api/account/recover`, `/reset-password`    | Uses the recovery key, after a code               |
| `GET /api/account`, `/vault`                      | Who is signed in, and their sealed keys           |
| `POST /api/account/password`, `/recovery-key`     | Changes them. Needs the password again            |
| `POST /api/account/delete`                        | Deletes everything. Needs the password again      |
| `GET`, `POST /api/account/legal`                  | Terms still to be agreed to, and agreeing         |
| `GET /api/account/shares`, `/shares/:id/receipts` | Sent files and their receipts                     |
| `DELETE /api/account/shares/:id`                  | Stops one of them                                 |
| `GET`, `PUT`, `DELETE /api/account/inbox`         | The personal inbox link                           |
| `GET /api/account/inbox/items`                    | Files in it                                       |
| `POST /api/account/inbox/items/:id/open`          | Gives a token to download one                     |
| `DELETE /api/account/inbox/items/:id`             | Deletes one                                       |
| `GET`, `POST /api/account/payees`, `DELETE …/:id` | Payees the user confirmed, sealed                 |

## Open to everyone

| Request                         | Does                                         |
| ------------------------------- | -------------------------------------------- |
| `GET /api/health`               | Says that the Worker runs                    |
| `GET /api/inboxes/:id`          | Public key of an inbox                       |
| `POST /api/inboxes/:id/items`   | Reserves space for a file to it              |
| `GET /api/receipts/checkpoints` | Published heads of the receipt log           |
| `GET /api/receipts/log`         | Its entries, so that anyone can recompute it |
