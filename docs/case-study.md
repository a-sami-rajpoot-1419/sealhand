# Case study

## The problem

People send contracts and bank details by email. Two things go wrong. Someone reads them later, or someone
changes an account number on the way and the money is gone. Tools for the first problem are common. For the
second, people are told to "call and check", and get no help with it.

## The idea

A link that works without an account, where the server cannot read anything. For bank details, six words that
both people compare by phone. The account number stays hidden until they match.

## Hard parts

**The server must limit password guesses without knowing the password.** The browser mixes the password with
a secret from the link and sends only a value derived from both. The server can count failures, but cannot
guess by itself. A stranger without the link cannot lock it either.

**A link that works once must survive a bad connection.** Looking at a link uses nothing up. Opening it takes
one database lock and gives a token for that opening, so a broken download can continue while a second person
is refused. A test opens one link 50 times at once and expects one success.

**A receipt that does not claim too much.** It is signed with a key that only holders of the file's key can
derive, and goes into a public log where a later change shows. It cannot prove who opened the file, and the
interface says so.

**Free hosting.** All users share 900 MB. Space is reserved before an upload, each network has a daily share,
and the site says when it is full.

**No dead end if we disappear.** Files use the open age format. Tests open ours with the official tool, and its
files with our code.

## What testing found

Tests are only worth something if they can fail. Some of what they caught:

- One link could have used up everyone's monthly traffic in half an hour.
- A wrong password was refused faster for unknown addresses, which showed who has an account.
- Browsers may restart a background helper in the middle of a download. The file was then lost.
- The heading took focus a moment late and swallowed the first letters someone typed.

[security-review.md](security-review.md) lists the rest, with the test for each.

## Results

- The same user journeys pass in Chromium, Firefox and WebKit, at desktop and phone size.
- Public pages score 95 or more for speed, accessibility and search on this computer (`pnpm test:audit`).
- Speed is measured next to other tools, including where we lose: [benchmarks.md](benchmarks.md).

## What I would do next

Get an outside audit, and try it with people who send invoices for a living. Neither has happened yet.
