# Public pages and legal documents

The public pages are written to files when the site is built, so they can be read without scripts. Links to
files, inboxes and account pages are never written out or listed, and tell search engines to stay away.

| What                             | Where                           |
| -------------------------------- | ------------------------------- |
| Operator, address, security date | `apps/web/src/content/site.ts`  |
| Help articles                    | `apps/web/src/content/help.ts`  |
| Legal documents                  | `apps/web/src/content/legal.ts` |
| Titles and descriptions          | `apps/web/src/content/pages.ts` |
| Icons and the shared picture     | `e2e/make-images.ts` draws them |

A new help article or legal document appears in the lists, the sitemap and the tests by itself.

## Before opening to the public

- No lawyer has read the legal documents. Have that done before charging money.
- `site.ts` holds the operator's details. The legal pages say that they are drafts while any are missing.
- Make sure you can keep what the documents promise. Among other things: an answer to security reports
  within 5 days and to privacy requests within a month, a person who reads every report, and 30 days' notice
  before closing.

## Being found by search engines

The build writes titles, descriptions, structured data, `sitemap.xml`, `robots.txt`, `security.txt`, and
`llms.txt` and `llms-full.txt` for AI assistants. All of it comes from the texts of the site, so it changes
with them. `pnpm live:smoke` checks these files on the live site, and `watch.yml` runs it every hour.

No search engine lists a new site by itself quickly, so its owner has to ask:

1. Open Google Search Console, add a property of the type **URL prefix** with the address of the site.
2. Choose the **HTML tag** check. Put its `content` in `googleVerification` in `apps/web/src/content/site.ts`
   and publish. Leave it there afterwards, or Google forgets who owns the site.
3. Press **Verify**, then hand in `sitemap.xml` under **Sitemaps**.
4. Bing Webmaster Tools can take all of this over from Google.

Being listed can take days to weeks, and nobody can promise a place.

## Changing a legal document

The database keeps the version and SHA-256 of every published text, and which versions each account
accepted. A published version is never edited.

1. Change the text in `legal.ts` and its version in `packages/shared/src/legal.ts`.
2. Add a migration that inserts the new version and its hash. `apps/web/src/content/legal.test.ts` fails until
   both match, and shows the hash it expects. The table refuses all writes, so lift that around the insert, as
   `supabase/migrations/20261224000700_legal.sql` does.
3. Apply the migration before the new site goes live. For a while some people still see the last version, and
   both are accepted.

If the document needs agreement, everyone with an account is then asked for it the next time they open their
account. The hash covers the text before the operator's details are filled in.
