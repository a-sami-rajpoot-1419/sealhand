# Benchmarks

Written by `pnpm bench:docs` from `bench/results/published.json`, which holds every single run.

Measured on 2026-12-23 at commit `55a405297e65`, on Intel(R) Core(TM) i5-10310U CPU @ 1.70GHz, 8 threads, 31 GiB of memory, Linux 7.2.15-76070215-generic, power setting "powersave", load 2.4 at the start. This was a laptop in normal use, not a quiet test machine.

**Times in WebKit and for 1 GB are missing: another program used the processor while they were measured. They will follow.**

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

Each run uses a new worker, so nothing is warmed up. Methods take turns. Files hold random bytes and are read from disk. The result is thrown away, so neither saving nor the network counts. "95% within" is the nearest measured run, which is the slowest one when there are fewer than 20.

## Seal

| Where      | Method           | Size   | Median  | 95% within | Speed     | Runs |
| ---------- | ---------------- | ------ | ------- | ---------- | --------- | ---- |
| Chromium   | Sealhand         | 1 MB   | 63 ms   | 73 ms      | 16 MB/s   | 20   |
| Chromium   | hat.sh           | 1 MB   | 377 ms  | 426 ms     | 3 MB/s    | 20   |
| Chromium   | Built-in AES-GCM | 1 MB   | 3 ms    | 4 ms       | 303 MB/s  | 20   |
| no browser | age program      | 1 MB   | 24 ms   | 25 ms      | 43 MB/s   | 20   |
| Chromium   | Sealhand         | 10 MB  | 199 ms  | 227 ms     | 50 MB/s   | 20   |
| Chromium   | hat.sh           | 10 MB  | 540 ms  | 596 ms     | 19 MB/s   | 20   |
| Chromium   | Built-in AES-GCM | 10 MB  | 31 ms   | 34 ms      | 327 MB/s  | 20   |
| no browser | age program      | 10 MB  | 14 ms   | 17 ms      | 719 MB/s  | 20   |
| Chromium   | Sealhand         | 50 MB  | 783 ms  | 855 ms     | 64 MB/s   | 20   |
| Chromium   | hat.sh           | 50 MB  | 1136 ms | 1295 ms    | 44 MB/s   | 20   |
| Chromium   | Built-in AES-GCM | 50 MB  | 151 ms  | 161 ms     | 331 MB/s  | 20   |
| no browser | age program      | 50 MB  | 39 ms   | 42 ms      | 1269 MB/s | 20   |
| Chromium   | Sealhand         | 250 MB | 3688 ms | 3877 ms    | 68 MB/s   | 7    |
| Chromium   | hat.sh           | 250 MB | 2024 ms | 2109 ms    | 124 MB/s  | 7    |
| Chromium   | Built-in AES-GCM | 250 MB | 738 ms  | 817 ms     | 339 MB/s  | 7    |
| no browser | age program      | 250 MB | 165 ms  | 179 ms     | 1518 MB/s | 7    |

## Open

| Where      | Method           | Size   | Median  | 95% within | Speed     | Runs |
| ---------- | ---------------- | ------ | ------- | ---------- | --------- | ---- |
| Chromium   | Sealhand         | 1 MB   | 54 ms   | 68 ms      | 19 MB/s   | 20   |
| Chromium   | hat.sh           | 1 MB   | 373 ms  | 433 ms     | 3 MB/s    | 20   |
| Chromium   | Built-in AES-GCM | 1 MB   | 3 ms    | 4 ms       | 313 MB/s  | 20   |
| no browser | age program      | 1 MB   | 23 ms   | 27 ms      | 43 MB/s   | 20   |
| Chromium   | Sealhand         | 10 MB  | 148 ms  | 159 ms     | 68 MB/s   | 20   |
| Chromium   | hat.sh           | 10 MB  | 543 ms  | 616 ms     | 18 MB/s   | 20   |
| Chromium   | Built-in AES-GCM | 10 MB  | 30 ms   | 36 ms      | 330 MB/s  | 20   |
| no browser | age program      | 10 MB  | 14 ms   | 15 ms      | 730 MB/s  | 20   |
| Chromium   | Sealhand         | 50 MB  | 557 ms  | 642 ms     | 90 MB/s   | 20   |
| Chromium   | hat.sh           | 50 MB  | 1132 ms | 1312 ms    | 44 MB/s   | 20   |
| Chromium   | Built-in AES-GCM | 50 MB  | 154 ms  | 169 ms     | 324 MB/s  | 20   |
| no browser | age program      | 50 MB  | 41 ms   | 44 ms      | 1225 MB/s | 20   |
| Chromium   | Sealhand         | 250 MB | 2573 ms | 2832 ms    | 97 MB/s   | 7    |
| Chromium   | hat.sh           | 250 MB | 2117 ms | 2392 ms    | 118 MB/s  | 7    |
| Chromium   | Built-in AES-GCM | 250 MB | 800 ms  | 840 ms     | 312 MB/s  | 7    |
| no browser | age program      | 250 MB | 171 ms  | 186 ms     | 1459 MB/s | 7    |

## Other browsers

### Seal

| Where   | Method           | Size   | Median  | 95% within | Speed    | Runs |
| ------- | ---------------- | ------ | ------- | ---------- | -------- | ---- |
| Firefox | Sealhand         | 1 MB   | 64 ms   | 75 ms      | 16 MB/s  | 20   |
| Firefox | hat.sh           | 1 MB   | 523 ms  | 547 ms     | 2 MB/s   | 20   |
| Firefox | Built-in AES-GCM | 1 MB   | 3 ms    | 5 ms       | 333 MB/s | 20   |
| Firefox | Sealhand         | 10 MB  | 233 ms  | 265 ms     | 43 MB/s  | 20   |
| Firefox | hat.sh           | 10 MB  | 749 ms  | 820 ms     | 13 MB/s  | 20   |
| Firefox | Built-in AES-GCM | 10 MB  | 29 ms   | 31 ms      | 345 MB/s | 20   |
| Firefox | Sealhand         | 50 MB  | 1303 ms | 1370 ms    | 38 MB/s  | 20   |
| Firefox | hat.sh           | 50 MB  | 1771 ms | 1837 ms    | 28 MB/s  | 20   |
| Firefox | Built-in AES-GCM | 50 MB  | 146 ms  | 155 ms     | 342 MB/s | 20   |
| Firefox | Sealhand         | 250 MB | 7181 ms | 11172 ms   | 35 MB/s  | 7    |
| Firefox | hat.sh           | 250 MB | 3644 ms | 4077 ms    | 69 MB/s  | 7    |
| Firefox | Built-in AES-GCM | 250 MB | 783 ms  | 795 ms     | 319 MB/s | 7    |

### Open

| Where   | Method           | Size   | Median  | 95% within | Speed    | Runs |
| ------- | ---------------- | ------ | ------- | ---------- | -------- | ---- |
| Firefox | Sealhand         | 1 MB   | 48 ms   | 54 ms      | 21 MB/s  | 20   |
| Firefox | hat.sh           | 1 MB   | 529 ms  | 579 ms     | 2 MB/s   | 20   |
| Firefox | Built-in AES-GCM | 1 MB   | 3 ms    | 5 ms       | 333 MB/s | 20   |
| Firefox | Sealhand         | 10 MB  | 173 ms  | 204 ms     | 58 MB/s  | 20   |
| Firefox | hat.sh           | 10 MB  | 762 ms  | 827 ms     | 13 MB/s  | 20   |
| Firefox | Built-in AES-GCM | 10 MB  | 33 ms   | 38 ms      | 303 MB/s | 20   |
| Firefox | Sealhand         | 50 MB  | 1034 ms | 1145 ms    | 48 MB/s  | 20   |
| Firefox | hat.sh           | 50 MB  | 1804 ms | 1994 ms    | 28 MB/s  | 20   |
| Firefox | Built-in AES-GCM | 50 MB  | 168 ms  | 182 ms     | 298 MB/s | 20   |
| Firefox | Sealhand         | 250 MB | 6476 ms | 7118 ms    | 39 MB/s  | 7    |
| Firefox | hat.sh           | 250 MB | 3707 ms | 4025 ms    | 67 MB/s  | 7    |
| Firefox | Built-in AES-GCM | 250 MB | 862 ms  | 915 ms     | 290 MB/s | 7    |

## Password

Slow on purpose: it makes guessing expensive. Sealhand uses Argon2id with 64 MiB and 3 passes, hat.sh with 64 MiB and 2.

| Where    | Method   | Size | Median | 95% within | Speed | Runs |
| -------- | -------- | ---- | ------ | ---------- | ----- | ---- |
| Chromium | Sealhand | -    | 266 ms | 281 ms     | -     | 20   |
| Chromium | hat.sh   | -    | 353 ms | 372 ms     | -     | 20   |
| Firefox  | Sealhand | -    | 278 ms | 317 ms     | -     | 20   |
| Firefox  | hat.sh   | -    | 540 ms | 590 ms     | -     | 20   |

## Memory

The most that all processes of the browser used on top of an open page, looking every 25 ms. A shorter peak can be missed. A new browser for each run.

| Where      | Method           | Work | Size    | Median  | Highest | Runs |
| ---------- | ---------------- | ---- | ------- | ------- | ------- | ---- |
| Chromium   | Sealhand         | Seal | 1000 MB | 113 MB  | 114 MB  | 3    |
| Chromium   | hat.sh           | Seal | 1000 MB | 557 MB  | 558 MB  | 3    |
| Chromium   | Built-in AES-GCM | Seal | 1000 MB | 85 MB   | 88 MB   | 3    |
| Firefox    | Sealhand         | Seal | 1000 MB | 199 MB  | 233 MB  | 3    |
| Firefox    | hat.sh           | Seal | 1000 MB | 852 MB  | 861 MB  | 3    |
| Firefox    | Built-in AES-GCM | Seal | 1000 MB | 228 MB  | 228 MB  | 3    |
| WebKit     | Sealhand         | Seal | 1000 MB | 128 MB  | 130 MB  | 3    |
| WebKit     | hat.sh           | Seal | 1000 MB | 1439 MB | 1447 MB | 3    |
| WebKit     | Built-in AES-GCM | Seal | 1000 MB | 113 MB  | 122 MB  | 3    |
| no browser | age program      | Seal | 1000 MB | 6 MB    | 6 MB    | 3    |
| Chromium   | Sealhand         | Open | 1000 MB | 95 MB   | 97 MB   | 3    |
| Chromium   | hat.sh           | Open | 1000 MB | 617 MB  | 625 MB  | 3    |
| Chromium   | Built-in AES-GCM | Open | 1000 MB | 86 MB   | 87 MB   | 3    |
| Firefox    | Sealhand         | Open | 1000 MB | 173 MB  | 175 MB  | 3    |
| Firefox    | hat.sh           | Open | 1000 MB | 856 MB  | 884 MB  | 3    |
| Firefox    | Built-in AES-GCM | Open | 1000 MB | 221 MB  | 223 MB  | 3    |
| WebKit     | Sealhand         | Open | 1000 MB | 125 MB  | 131 MB  | 3    |
| WebKit     | hat.sh           | Open | 1000 MB | 703 MB  | 781 MB  | 3    |
| WebKit     | Built-in AES-GCM | Open | 1000 MB | 119 MB  | 120 MB  | 3    |
| no browser | age program      | Open | 1000 MB | 5 MB    | 5 MB    | 3    |

## What this does not show

- Phones, other computers, or real Safari. WebKit here is a test build on Linux.
- Sending and receiving, which usually takes longer than encrypting.
- Hosted services. Timing them would mostly compare networks.
