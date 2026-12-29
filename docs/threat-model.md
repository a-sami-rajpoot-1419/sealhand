# Threat model and limits

What Sealhand protects, from whom, and where that ends. **No outside party has audited it.**

## What we protect

File and text contents, names and types, payment details and who the payee is, account keys, link secrets and
passwords.

## From whom

| Someone who                                   | Can                                                    | Cannot                                            |
| --------------------------------------------- | ------------------------------------------------------ | ------------------------------------------------- |
| Reads the network                             | See that a person uses the site                        | Read or change anything, unless TLS is broken     |
| Copies our database and storage               | See sizes, times and keyed hashes                      | Open a file, or an account with a good password   |
| Runs the server, but serves honest code       | Delete files, refuse service, see addresses and emails | Open files, or test passwords without the link    |
| Runs the server and **changes the code**      | Steal keys of everyone who then uses the site          | Open earlier files whose keys never return to it  |
| Has a link                                    | Open the file, or guess its password within limits     | Guess without limit                               |
| Changes bank details in an email              | Send a different link                                  | Pass the six words, if they are compared by phone |
| Knows an account's password                   | Sign in, unless an authenticator app is set up         | Get past the app without the phone or a code      |
| Finds a computer someone walked away from     | Use the open account for up to 15 minutes              | Change password, email or keys without them       |
| Reads the operator's mailbox                  | Read reports, and decide one whose link is unused      | Open a reported file without `REPORT_KEY`         |
| Hacks the server, while you use the extension | Refuse service, and see what any server sees           | Change the code that handles your keys            |
| Opens a page of another site                  | Nothing                                                | Act with a visitor's session                      |

## What we cannot do

- **Protect from altered code.** You trust the site each time you open it. Published hashes let someone
  check it, and most people will not. The browser extension brings its own code, so a hacked server cannot
  change that. You then trust the store and our updates instead, and the other person may still use the site.
- **Protect a device** with malware or a hostile browser extension.
- **Take back a file** that someone has opened. Revoking a link stops later openings.
- **Prove who opened a file.** A receipt shows that someone with the key did.
- **Prove who owns a bank account.** We check the form of the number only.
- **Look for malware.** We cannot see inside files. People can report a link, and may share the key of that one
  file so that a person can check it.
- **Recover an account** when both the password and the recovery key are lost.
- **Hide who talks to whom** from us completely. We store networks only as keyed hashes that expire, but
  requests pass through Cloudflare and Supabase, which see addresses.

## Limits of the free service

- 25 MB for 24 hours without an account, 50 MB for 7 days with one.
- Everyone shares 900 MB of storage and a monthly traffic budget. When either is used up, the site says so
  and stops new files.
- No promise of availability. There is one database in one region.

What our own review found: [security-review.md](security-review.md).
