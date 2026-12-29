# The browser extension

Sends, opens and locks files and texts from the browser's toolbar, without an account. **It is not in a store
yet.** Its code is the site's own code, built into a package.

## What it adds, and what not

- A hacked Sealhand server cannot change the extension's code. It can change the website's.
- This protects whoever uses the extension. If the other person uses the website, they still trust it.
- People trust the store and our updates instead. A store's review is not a security audit.

## Permissions

| In the manifest           | Why                                                                                  |
| ------------------------- | ------------------------------------------------------------------------------------ |
| `contextMenus`            | "Seal this text" on a selection, and "Open with Sealhand" on a Sealhand link         |
| `storage`                 | Carries that text or link to our page. In memory only, and deleted once read         |
| Access to the site        | Calls `/api/shares`. No other address can be reached, which its content policy rules |
| `wasm-unsafe-eval`        | Password hashing is WebAssembly from the package. No code is ever downloaded         |
| Data types (Firefox only) | What people send counts as data that leaves the browser, although it is encrypted    |

It puts no script into any page, cannot read pages, and has no analytics.

## How it differs from the site

- **No cookies.** It acts for nobody, even when someone is signed in on the website.
- **Files are built in memory,** because extensions cannot have the helper that writes to disk. Locking stops at
  1 GB, which was measured in Chromium 158 and Firefox 162. The website takes larger files.
- **Chromium** turns line breaks in a selection into spaces. The page says so.
- **Firefox** hands over only the first 16,384 characters of a selection. The page then asks to paste the text.
- **No email address in reports.** Whoever wants an answer can report on the website.

[api.md](api.md) describes what the API allows it, and the `outdated` answer for old versions.

## Build

Needs Node 24 and the pnpm version named in `package.json`.

```sh
pnpm install --frozen-lockfile
pnpm --filter @sealhand/extension build
```

`apps/extension/dist` then holds a folder and a zip for `chromium` and `firefox`. The same source gives the
same bytes on any computer. CI builds it twice and prints the hashes.

**To try it:** in Edge or Chrome open `edge://extensions` or `chrome://extensions`, switch on developer mode and
load the folder `dist/chromium`. In Firefox open `about:debugging`, choose "This Firefox" and load
`dist/firefox/manifest.json`. Firefox forgets it when it closes.

## Tests

`pnpm test:extension` drives a real Chromium and the installed Firefox against the local site. It needs the
local database, as the other browser tests do. CI also runs it in Edge. `EXTENSION_BROWSER` and `FIREFOX_BIN`
choose other programs.

## For store reviewers

Mozilla's `addons-linter` reports no errors. Its warnings about `Function` and `innerHTML` point into Zod and
React. Zod's use is switched off in `packages/shared/src/zod-config.ts` and forbidden by the content policy, and
our lint rules refuse React's `dangerouslySetInnerHTML`. Version 1 is for desktop only, not Firefox for Android.
