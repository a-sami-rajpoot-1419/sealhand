# Benchmarks

Written by `pnpm bench:docs` from `bench/results/published.json`, which holds every single run.

Measured on 2026-12-23 at commit `d6d8508ecdfd`, on Intel(R) Core(TM) i5-10310U CPU @ 1.70GHz, 8 threads, 31 GiB of memory, Linux 7.2.15-76070215-generic, power setting "powersave", load 1.6 at the start. This was a laptop in normal use, not a quiet test machine.

Versions: hat.sh 540d3cc, libsodium 0.7.10, Chromium 158.0.8127.18, Firefox 159.0, WebKit 27.2, age program v1.4.0.

## Repeat it

```bash
pnpm --filter @sealhand/bench exec playwright install chromium
pnpm bench        # about a minute, prints only
pnpm bench:full   # all browsers and sizes. Needs AGE_BIN, and writes the results
```

## What is compared

- **Sealhand:** the functions the site uses, with hashing and the encrypted file details.
- **hat.sh:** its own encryption script at commit `540d3cc`, driven as its page does. It always works with a password, so its times include preparing one. We removed the fixed half-second waits in its code.
- **Built-in AES-GCM:** the browser's own encryption in 1 MiB pieces. It is no file format, and shows what a browser could reach.
- **age program:** the official tool with the same keys and the same files as Sealhand, outside the browser. Includes starting the program.

Each run uses a new worker, so nothing is warmed up. Methods take turns, except at 1 GB, where each has its runs in a row while its memory is watched. Files hold random bytes and are read from disk. The result is thrown away, so neither saving nor the network counts. "95% within" is the nearest measured run, which is the slowest one when there are fewer than 20.

## Seal

| Where      | Method           | Size    | Median   | 95% within | Speed     | Runs |
| ---------- | ---------------- | ------- | -------- | ---------- | --------- | ---- |
| Chromium   | Sealhand         | 1 MB    | 68 ms    | 76 ms      | 15 MB/s   | 20   |
| Chromium   | hat.sh           | 1 MB    | 437 ms   | 467 ms     | 2 MB/s    | 20   |
| Chromium   | Built-in AES-GCM | 1 MB    | 4 ms     | 4 ms       | 286 MB/s  | 20   |
| no browser | age program      | 1 MB    | 8 ms     | 9 ms       | 130 MB/s  | 20   |
| Chromium   | Sealhand         | 10 MB   | 211 ms   | 228 ms     | 47 MB/s   | 20   |
| Chromium   | hat.sh           | 10 MB   | 566 ms   | 628 ms     | 18 MB/s   | 20   |
| Chromium   | Built-in AES-GCM | 10 MB   | 31 ms    | 37 ms      | 321 MB/s  | 20   |
| no browser | age program      | 10 MB   | 13 ms    | 17 ms      | 752 MB/s  | 20   |
| Chromium   | Sealhand         | 50 MB   | 865 ms   | 928 ms     | 58 MB/s   | 20   |
| Chromium   | hat.sh           | 50 MB   | 1227 ms  | 1364 ms    | 41 MB/s   | 20   |
| Chromium   | Built-in AES-GCM | 50 MB   | 167 ms   | 178 ms     | 299 MB/s  | 20   |
| no browser | age program      | 50 MB   | 40 ms    | 41 ms      | 1250 MB/s | 20   |
| Chromium   | Sealhand         | 250 MB  | 4019 ms  | 4252 ms    | 62 MB/s   | 7    |
| Chromium   | hat.sh           | 250 MB  | 2286 ms  | 2354 ms    | 109 MB/s  | 7    |
| Chromium   | Built-in AES-GCM | 250 MB  | 840 ms   | 869 ms     | 298 MB/s  | 7    |
| no browser | age program      | 250 MB  | 171 ms   | 178 ms     | 1460 MB/s | 7    |
| Chromium   | Sealhand         | 1000 MB | 18941 ms | 19195 ms   | 53 MB/s   | 3    |
| Chromium   | hat.sh           | 1000 MB | 5636 ms  | 5641 ms    | 177 MB/s  | 3    |
| Chromium   | Built-in AES-GCM | 1000 MB | 4288 ms  | 4452 ms    | 233 MB/s  | 3    |
| no browser | age program      | 1000 MB | 635 ms   | 641 ms     | 1576 MB/s | 3    |

## Open

| Where      | Method           | Size    | Median   | 95% within | Speed     | Runs |
| ---------- | ---------------- | ------- | -------- | ---------- | --------- | ---- |
| Chromium   | Sealhand         | 1 MB    | 58 ms    | 64 ms      | 17 MB/s   | 20   |
| Chromium   | hat.sh           | 1 MB    | 437 ms   | 452 ms     | 2 MB/s    | 20   |
| Chromium   | Built-in AES-GCM | 1 MB    | 4 ms     | 4 ms       | 286 MB/s  | 20   |
| no browser | age program      | 1 MB    | 8 ms     | 8 ms       | 132 MB/s  | 20   |
| Chromium   | Sealhand         | 10 MB   | 157 ms   | 169 ms     | 64 MB/s   | 20   |
| Chromium   | hat.sh           | 10 MB   | 575 ms   | 619 ms     | 17 MB/s   | 20   |
| Chromium   | Built-in AES-GCM | 10 MB   | 32 ms    | 34 ms      | 317 MB/s  | 20   |
| no browser | age program      | 10 MB   | 13 ms    | 15 ms      | 746 MB/s  | 20   |
| Chromium   | Sealhand         | 50 MB   | 615 ms   | 660 ms     | 81 MB/s   | 20   |
| Chromium   | hat.sh           | 50 MB   | 1254 ms  | 1348 ms    | 40 MB/s   | 20   |
| Chromium   | Built-in AES-GCM | 50 MB   | 169 ms   | 182 ms     | 296 MB/s  | 20   |
| no browser | age program      | 50 MB   | 41 ms    | 47 ms      | 1229 MB/s | 20   |
| Chromium   | Sealhand         | 250 MB  | 2780 ms  | 3002 ms    | 90 MB/s   | 7    |
| Chromium   | hat.sh           | 250 MB  | 2322 ms  | 2679 ms    | 108 MB/s  | 7    |
| Chromium   | Built-in AES-GCM | 250 MB  | 841 ms   | 851 ms     | 297 MB/s  | 7    |
| no browser | age program      | 250 MB  | 174 ms   | 179 ms     | 1433 MB/s | 7    |
| Chromium   | Sealhand         | 1000 MB | 11971 ms | 12082 ms   | 84 MB/s   | 3    |
| Chromium   | hat.sh           | 1000 MB | 6648 ms  | 7410 ms    | 150 MB/s  | 3    |
| Chromium   | Built-in AES-GCM | 1000 MB | 4119 ms  | 5111 ms    | 243 MB/s  | 3    |
| no browser | age program      | 1000 MB | 653 ms   | 661 ms     | 1531 MB/s | 3    |

## Other browsers

### Seal

| Where   | Method           | Size    | Median   | 95% within | Speed    | Runs |
| ------- | ---------------- | ------- | -------- | ---------- | -------- | ---- |
| Firefox | Sealhand         | 1 MB    | 65 ms    | 72 ms      | 15 MB/s  | 20   |
| Firefox | hat.sh           | 1 MB    | 559 ms   | 580 ms     | 2 MB/s   | 20   |
| Firefox | Built-in AES-GCM | 1 MB    | 3 ms     | 4 ms       | 333 MB/s | 20   |
| Firefox | Sealhand         | 10 MB   | 243 ms   | 263 ms     | 41 MB/s  | 20   |
| Firefox | hat.sh           | 10 MB   | 775 ms   | 840 ms     | 13 MB/s  | 20   |
| Firefox | Built-in AES-GCM | 10 MB   | 31 ms    | 32 ms      | 323 MB/s | 20   |
| Firefox | Sealhand         | 50 MB   | 1468 ms  | 1576 ms    | 34 MB/s  | 20   |
| Firefox | hat.sh           | 50 MB   | 2001 ms  | 2037 ms    | 25 MB/s  | 20   |
| Firefox | Built-in AES-GCM | 50 MB   | 153 ms   | 157 ms     | 327 MB/s | 20   |
| Firefox | Sealhand         | 250 MB  | 7742 ms  | 8540 ms    | 32 MB/s  | 7    |
| Firefox | hat.sh           | 250 MB  | 3881 ms  | 4014 ms    | 64 MB/s  | 7    |
| Firefox | Built-in AES-GCM | 250 MB  | 797 ms   | 973 ms     | 314 MB/s | 7    |
| WebKit  | Sealhand         | 1 MB    | 87 ms    | 96 ms      | 11 MB/s  | 20   |
| WebKit  | hat.sh           | 1 MB    | 439 ms   | 448 ms     | 2 MB/s   | 20   |
| WebKit  | Built-in AES-GCM | 1 MB    | 4 ms     | 5 ms       | 250 MB/s | 20   |
| WebKit  | Sealhand         | 10 MB   | 310 ms   | 345 ms     | 32 MB/s  | 20   |
| WebKit  | hat.sh           | 10 MB   | 506 ms   | 541 ms     | 20 MB/s  | 20   |
| WebKit  | Built-in AES-GCM | 10 MB   | 30 ms    | 33 ms      | 333 MB/s | 20   |
| WebKit  | Sealhand         | 50 MB   | 1201 ms  | 1626 ms    | 42 MB/s  | 20   |
| WebKit  | hat.sh           | 50 MB   | 708 ms   | 915 ms     | 71 MB/s  | 20   |
| WebKit  | Built-in AES-GCM | 50 MB   | 126 ms   | 194 ms     | 397 MB/s | 20   |
| WebKit  | Sealhand         | 250 MB  | 5664 ms  | 6244 ms    | 44 MB/s  | 7    |
| WebKit  | hat.sh           | 250 MB  | 1808 ms  | 1967 ms    | 138 MB/s | 7    |
| WebKit  | Built-in AES-GCM | 250 MB  | 698 ms   | 956 ms     | 358 MB/s | 7    |
| Firefox | Sealhand         | 1000 MB | 31178 ms | 33882 ms   | 32 MB/s  | 3    |
| Firefox | hat.sh           | 1000 MB | 10613 ms | 10644 ms   | 94 MB/s  | 3    |
| Firefox | Built-in AES-GCM | 1000 MB | 3913 ms  | 3937 ms    | 256 MB/s | 3    |
| WebKit  | Sealhand         | 1000 MB | 23142 ms | 23514 ms   | 43 MB/s  | 3    |
| WebKit  | hat.sh           | 1000 MB | 5791 ms  | 5886 ms    | 173 MB/s | 3    |
| WebKit  | Built-in AES-GCM | 1000 MB | 3040 ms  | 3051 ms    | 329 MB/s | 3    |

### Open

| Where   | Method           | Size    | Median   | 95% within | Speed    | Runs |
| ------- | ---------------- | ------- | -------- | ---------- | -------- | ---- |
| Firefox | Sealhand         | 1 MB    | 49 ms    | 55 ms      | 20 MB/s  | 20   |
| Firefox | hat.sh           | 1 MB    | 560 ms   | 576 ms     | 2 MB/s   | 20   |
| Firefox | Built-in AES-GCM | 1 MB    | 3 ms     | 4 ms       | 333 MB/s | 20   |
| Firefox | Sealhand         | 10 MB   | 177 ms   | 188 ms     | 56 MB/s  | 20   |
| Firefox | hat.sh           | 10 MB   | 785 ms   | 841 ms     | 13 MB/s  | 20   |
| Firefox | Built-in AES-GCM | 10 MB   | 35 ms    | 37 ms      | 286 MB/s | 20   |
| Firefox | Sealhand         | 50 MB   | 1180 ms  | 1236 ms    | 42 MB/s  | 20   |
| Firefox | hat.sh           | 50 MB   | 2034 ms  | 2104 ms    | 25 MB/s  | 20   |
| Firefox | Built-in AES-GCM | 50 MB   | 176 ms   | 180 ms     | 284 MB/s | 20   |
| Firefox | Sealhand         | 250 MB  | 6178 ms  | 6288 ms    | 40 MB/s  | 7    |
| Firefox | hat.sh           | 250 MB  | 4092 ms  | 4215 ms    | 61 MB/s  | 7    |
| Firefox | Built-in AES-GCM | 250 MB  | 904 ms   | 929 ms     | 277 MB/s | 7    |
| WebKit  | Sealhand         | 1 MB    | 78 ms    | 84 ms      | 13 MB/s  | 20   |
| WebKit  | hat.sh           | 1 MB    | 443 ms   | 451 ms     | 2 MB/s   | 20   |
| WebKit  | Built-in AES-GCM | 1 MB    | 4 ms     | 4 ms       | 250 MB/s | 20   |
| WebKit  | Sealhand         | 10 MB   | 225 ms   | 342 ms     | 44 MB/s  | 20   |
| WebKit  | hat.sh           | 10 MB   | 509 ms   | 575 ms     | 20 MB/s  | 20   |
| WebKit  | Built-in AES-GCM | 10 MB   | 29 ms    | 36 ms      | 345 MB/s | 20   |
| WebKit  | Sealhand         | 50 MB   | 769 ms   | 991 ms     | 65 MB/s  | 20   |
| WebKit  | hat.sh           | 50 MB   | 698 ms   | 821 ms     | 72 MB/s  | 20   |
| WebKit  | Built-in AES-GCM | 50 MB   | 128 ms   | 160 ms     | 391 MB/s | 20   |
| WebKit  | Sealhand         | 250 MB  | 4279 ms  | 4436 ms    | 58 MB/s  | 7    |
| WebKit  | hat.sh           | 250 MB  | 1792 ms  | 2188 ms    | 140 MB/s | 7    |
| WebKit  | Built-in AES-GCM | 250 MB  | 681 ms   | 850 ms     | 367 MB/s | 7    |
| Firefox | Sealhand         | 1000 MB | 23278 ms | 24101 ms   | 43 MB/s  | 3    |
| Firefox | hat.sh           | 1000 MB | 11614 ms | 11775 ms   | 86 MB/s  | 3    |
| Firefox | Built-in AES-GCM | 1000 MB | 4440 ms  | 4472 ms    | 225 MB/s | 3    |
| WebKit  | Sealhand         | 1000 MB | 15081 ms | 15104 ms   | 66 MB/s  | 3    |
| WebKit  | hat.sh           | 1000 MB | 6056 ms  | 6071 ms    | 165 MB/s | 3    |
| WebKit  | Built-in AES-GCM | 1000 MB | 3103 ms  | 3138 ms    | 322 MB/s | 3    |

## Password

Slow on purpose: it makes guessing expensive. Sealhand uses Argon2id with 64 MiB and 3 passes, hat.sh with 64 MiB and 2.

| Where    | Method   | Size | Median | 95% within | Speed | Runs |
| -------- | -------- | ---- | ------ | ---------- | ----- | ---- |
| Chromium | Sealhand | -    | 287 ms | 295 ms     | -     | 20   |
| Chromium | hat.sh   | -    | 398 ms | 405 ms     | -     | 20   |
| Firefox  | Sealhand | -    | 283 ms | 285 ms     | -     | 20   |
| Firefox  | hat.sh   | -    | 534 ms | 542 ms     | -     | 20   |
| WebKit   | Sealhand | -    | 291 ms | 324 ms     | -     | 20   |
| WebKit   | hat.sh   | -    | 392 ms | 433 ms     | -     | 20   |

## Memory

The most that all processes of the browser used on top of an open page, looking every 25 ms. A shorter peak can be missed. A new browser for each run.

| Where      | Method           | Work | Size    | Median  | Highest | Runs |
| ---------- | ---------------- | ---- | ------- | ------- | ------- | ---- |
| Chromium   | Sealhand         | Seal | 1000 MB | 112 MB  | 112 MB  | 3    |
| Chromium   | hat.sh           | Seal | 1000 MB | 536 MB  | 547 MB  | 3    |
| Chromium   | Built-in AES-GCM | Seal | 1000 MB | 84 MB   | 87 MB   | 3    |
| Firefox    | Sealhand         | Seal | 1000 MB | 193 MB  | 231 MB  | 3    |
| Firefox    | hat.sh           | Seal | 1000 MB | 884 MB  | 975 MB  | 3    |
| Firefox    | Built-in AES-GCM | Seal | 1000 MB | 224 MB  | 228 MB  | 3    |
| WebKit     | Sealhand         | Seal | 1000 MB | 128 MB  | 131 MB  | 3    |
| WebKit     | hat.sh           | Seal | 1000 MB | 1131 MB | 1140 MB | 3    |
| WebKit     | Built-in AES-GCM | Seal | 1000 MB | 119 MB  | 120 MB  | 3    |
| no browser | age program      | Seal | 1000 MB | 5 MB    | 6 MB    | 3    |
| Chromium   | Sealhand         | Open | 1000 MB | 94 MB   | 95 MB   | 3    |
| Chromium   | hat.sh           | Open | 1000 MB | 557 MB  | 558 MB  | 3    |
| Chromium   | Built-in AES-GCM | Open | 1000 MB | 86 MB   | 88 MB   | 3    |
| Firefox    | Sealhand         | Open | 1000 MB | 250 MB  | 251 MB  | 3    |
| Firefox    | hat.sh           | Open | 1000 MB | 911 MB  | 918 MB  | 3    |
| Firefox    | Built-in AES-GCM | Open | 1000 MB | 225 MB  | 230 MB  | 3    |
| WebKit     | Sealhand         | Open | 1000 MB | 133 MB  | 134 MB  | 3    |
| WebKit     | hat.sh           | Open | 1000 MB | 780 MB  | 792 MB  | 3    |
| WebKit     | Built-in AES-GCM | Open | 1000 MB | 119 MB  | 119 MB  | 3    |
| no browser | age program      | Open | 1000 MB | 6 MB    | 6 MB    | 3    |

## What this does not show

- Phones, other computers, or real Safari. WebKit here is a test build on Linux.
- Sending and receiving, which usually takes longer than encrypting.
- Hosted services. Timing them would mostly compare networks.
