# Contributing

1. Follow [README.md](README.md) to run the project, and make sure that `pnpm check` passes.
2. Work on a branch named `feature/…` or `fix/…`, with one topic in it.
3. Add a test that fails without your change.
4. Write commit messages as `type(area): what it does`, such as `fix(web): keep the chosen file`.
5. Open a pull request and fill in its template. The same checks run there, plus three browser engines. If you
   do not have write access, they start after the owner has looked at your change.
6. The owner approves and merges. Nobody can push to `main` directly.

What you contribute is under the [Apache License 2.0](LICENSE), like the rest.

## Rules that keep it safe

- No own cryptography. Use the functions in `packages/crypto`, and update
  [docs/crypto-spec.md](docs/crypto-spec.md) with any change there.
- The database decides who may do what. A new function in `api` gets typed parameters, starts from the
  session, and has a test in which another user tries it.
- Migrations only add. The version before must keep working with the new database.
- Never log or return a token, key, address or file name.
- New packages need a reason. Versions younger than 14 days are refused by pnpm.
- Texts for users are short and plain, and claim only what a test shows.
