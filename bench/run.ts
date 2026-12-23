/**
 * Measures Sealhand next to other ways to encrypt a file, on this computer.
 *   pnpm bench        about a minute, prints only
 *   pnpm bench:full   more runs, sizes and browsers, and writes results/published.json
 * Set AGE_BIN to the age program (1.3+) to include it.
 */
import { createCipheriv, createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createReadStream, createWriteStream, openAsBlob } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join, relative, sep } from 'node:path';
import { Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { type BrowserType, chromium, firefox, webkit } from '@playwright/test';
import { encryptFile, generateKeyPair, PASSWORD_PARAMS } from '@sealhand/crypto';
import { build } from 'vite';
import { machine, peakMemory, run, timeProgram } from './machine.ts';
import type { Keys, Reply } from './page/job.ts';
import type { Method } from './page/main.ts';
import { percentile, type Results, type Sample } from './results.ts';

const FULL = process.argv.includes('--full');
const MB = 1_000_000;
interface Plan {
  engines: string[];
  sizes: readonly { megabytes: number; runs: number }[];
  passwordRuns: number;
  memory: { megabytes: number; runs: number } | null;
}
const QUICK_PLAN: Plan = {
  engines: ['chromium'],
  sizes: [1, 10, 50].map((megabytes) => ({ megabytes, runs: 5 })),
  passwordRuns: 5,
  memory: null,
};
const FULL_PLAN: Plan = {
  engines: ['chromium', 'firefox', 'webkit'],
  sizes: [
    { megabytes: 1, runs: 20 },
    { megabytes: 10, runs: 20 },
    { megabytes: 50, runs: 20 },
    { megabytes: 250, runs: 7 },
  ],
  passwordRuns: 20,
  memory: { megabytes: 1000, runs: 3 },
};
const PLAN = FULL ? FULL_PLAN : QUICK_PLAN;
const ENGINES: Record<string, BrowserType> = { chromium, firefox, webkit };
const METHODS: Method[] = ['sealhand', 'hat', 'webcrypto'];
const AGE = process.env.AGE_BIN;
if (FULL && !AGE) throw new Error('Set AGE_BIN to the age program for published results');

const here = import.meta.dirname;
const say = (text: string): boolean => process.stdout.write(`${text}\n`);

// The last version of hat.sh, checked so that the numbers are about exactly this code.
const HAT = {
  commit: '540d3ccfd2a12b4ed96b78a776c764f899678b6c',
  files: {
    'sw.js': '97c4c7cb23db33b1dd022fc8816a8cf1a0659a2aa0d472b5562996530755849b',
    'config.js': '7d2cef98f6a80c9063de44afd28a16a03fd0b07b5380b6beef2d2291541b88e9',
  },
};

async function fetchHat(): Promise<string> {
  const folder = join(here, '.cache/hat.sh');
  await mkdir(folder, { recursive: true });
  for (const [name, sha256] of Object.entries(HAT.files)) {
    const path = join(folder, name);
    const good = (bytes: Uint8Array): boolean =>
      createHash('sha256').update(bytes).digest('hex') === sha256;
    const cached = await readFile(path).catch(() => null);
    if (cached && good(cached)) continue;
    const url = `https://raw.githubusercontent.com/sh-dv/hat.sh/${HAT.commit}/service-worker/${name}`;
    const response = await fetch(url, { signal: AbortSignal.timeout(20_000) });
    if (!response.ok) throw new Error(`Could not fetch ${url}: ${response.status}`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (!good(bytes)) throw new Error(`${url} is not the expected file`);
    await writeFile(path, bytes);
  }
  return join(folder, 'sw.js');
}

async function buildPage(): Promise<string> {
  const outDir = join(here, '.cache/page');
  const sw = await fetchHat();
  await build({
    root: join(here, 'page'),
    configFile: false,
    logLevel: 'error',
    build: { outDir, emptyOutDir: true, target: 'esnext', chunkSizeWarningLimit: 5000 },
    resolve: {
      alias: {
        'hat.sh/sw': sw,
        'libsodium-wrappers': join(here, 'node_modules/libsodium-wrappers'),
      },
    },
    worker: {
      format: 'es',
      plugins: () => [
        {
          // hat.sh waits half a second before each piece it decrypts. That is not encryption work.
          name: 'no-waiting',
          transform: (code: string, id: string) =>
            id === sw
              ? code.replaceAll('setTimeout(function () {', '((f) => f())(function () {')
              : null,
        },
      ],
    },
  });
  return outDir;
}

async function serve(folder: string) {
  const types: Record<string, string> = {
    '.html': 'text/html',
    '.js': 'text/javascript',
    '.wasm': 'application/wasm',
  };
  // Read beforehand, so that no request can ask for anything else on this computer.
  const files = new Map<string, Buffer>();
  for (const entry of await readdir(folder, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    files.set(`/${relative(folder, path).split(sep).join('/')}`, await readFile(path));
  }
  const server = createServer((request, response) => {
    const path = request.url === '/' ? '/index.html' : (request.url ?? '');
    const body = files.get(path);
    if (!body) response.writeHead(404).end();
    else
      response.writeHead(200, { 'content-type': types[extname(path)] ?? 'text/plain' }).end(body);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('No port');
  return { url: `http://localhost:${address.port}/`, close: () => server.close() };
}

interface Fixture {
  plain: string;
  /** The same content, encrypted for each method. */
  encrypted: Record<Method, string>;
  keys: Keys;
}

const PIECE = 1024 * 1024;
const HAT_PIECE = 64 * PIECE;

async function* pieces(path: string, size: number): AsyncGenerator<Buffer> {
  for await (const chunk of createReadStream(path, { highWaterMark: size })) yield chunk as Buffer;
}

async function sealWithAes(from: string, to: string, key: Buffer): Promise<void> {
  const out = createWriteStream(to);
  await pipeline(async function* () {
    let index = 0;
    for await (const piece of pieces(from, PIECE)) {
      const iv = Buffer.alloc(12);
      iv.writeUInt32BE(index++, 8);
      const cipher = createCipheriv('aes-256-gcm', key, iv);
      yield Buffer.concat([cipher.update(piece), cipher.final(), cipher.getAuthTag()]);
    }
  }, out);
}

/** The file hat.sh would write. Its own code opens it during the measurement and would refuse a wrong one. */
async function sealWithHat(
  from: string,
  to: string,
  password: string,
  size: number,
): Promise<void> {
  const { default: sodium } = await import('libsodium-wrappers');
  await sodium.ready;
  const salt = sodium.randombytes_buf(sodium.crypto_pwhash_SALTBYTES);
  const key = sodium.crypto_pwhash(
    sodium.crypto_secretstream_xchacha20poly1305_KEYBYTES,
    password,
    salt,
    sodium.crypto_pwhash_OPSLIMIT_INTERACTIVE,
    sodium.crypto_pwhash_MEMLIMIT_INTERACTIVE,
    sodium.crypto_pwhash_ALG_ARGON2ID13,
  );
  const { state, header } = sodium.crypto_secretstream_xchacha20poly1305_init_push(key);
  await pipeline(async function* () {
    yield Buffer.concat([Buffer.from('zDKO6XYXioc'), salt, header]);
    let done = 0;
    for await (const piece of pieces(from, HAT_PIECE)) {
      done += piece.length;
      const tag =
        done === size
          ? sodium.crypto_secretstream_xchacha20poly1305_TAG_FINAL
          : sodium.crypto_secretstream_xchacha20poly1305_TAG_MESSAGE;
      yield sodium.crypto_secretstream_xchacha20poly1305_push(state, piece, null, tag);
    }
  }, createWriteStream(to));
}

async function prepare(folder: string, megabytes: number): Promise<Fixture> {
  const size = megabytes * MB;
  const plain = join(folder, `${megabytes}.bin`);
  // Random, so that nothing on the way can profit from repetition.
  await pipeline(function* () {
    for (let left = size; left > 0; left -= PIECE) yield randomBytes(Math.min(left, PIECE));
  }, createWriteStream(plain));

  const pair = await generateKeyPair();
  const aes = randomBytes(32);
  const password = randomBytes(12).toString('hex');
  const encrypted = {
    sealhand: `${plain}.age`,
    hat: `${plain}.enc`,
    webcrypto: `${plain}.aes`,
  };
  const file = await encryptFile(
    (await openAsBlob(plain)).stream(),
    { name: 'file.bin', type: '' },
    pair.recipient,
  );
  await file.stream.pipeTo(
    Writable.toWeb(createWriteStream(encrypted.sealhand)) as WritableStream<Uint8Array>,
  );
  await sealWithAes(plain, encrypted.webcrypto, aes);
  await sealWithHat(plain, encrypted.hat, password, size);
  const keys = {
    ...pair,
    digest: await file.digest,
    size,
    aesKey: aes.toString('base64'),
    password,
  };
  await writeFile(`${plain}.key`, `${pair.identity}\n`, { mode: 0o600 });
  return { plain, encrypted, keys };
}

const ageArguments = ({ plain, encrypted, keys }: Fixture, operation: 'encrypt' | 'decrypt') =>
  operation === 'encrypt'
    ? ['-r', keys.recipient, '-o', '/dev/null', plain]
    : ['-d', '-i', `${plain}.key`, '-o', '/dev/null', encrypted.sealhand];

/** Opens a new browser on the benchmark page and lets `work` measure with it. */
async function withBrowser<T>(
  name: string,
  url: string,
  work: (
    measure: (
      method: Method,
      operation: 'encrypt' | 'decrypt' | 'password',
      fixture: Fixture,
    ) => Promise<number>,
    version: string,
  ) => Promise<T>,
): Promise<T> {
  const engine = ENGINES[name];
  if (!engine) throw new Error(`Unknown browser ${name}`);
  const browser = await engine.launch();
  try {
    const page = await browser.newPage();
    await page.goto(url);
    await page.waitForFunction(() => 'measure' in window);
    return await work(async (method, operation, fixture) => {
      const path = operation === 'decrypt' ? fixture.encrypted[method] : fixture.plain;
      await page.locator('input').setInputFiles(path);
      const reply: Reply = await page.evaluate(([m, o, keys]) => window.measure(m, o, keys), [
        method,
        operation,
        fixture.keys,
      ] as const);
      const enough =
        operation === 'encrypt'
          ? reply.bytes > fixture.keys.size
          : reply.bytes === fixture.keys.size;
      if (operation !== 'password' && !enough) throw new Error(`${method} ${operation} lost data`);
      return reply.ms;
    }, browser.version());
  } finally {
    await browser.close();
  }
}

const samples: Sample[] = [];
const memory: Results['memory'] = [];
const versions: Record<string, string> = { hat: HAT.commit.slice(0, 7), libsodium: '0.7.10' };
const about = machine();
if (about.loadAtStart > 1)
  say(`Note: this computer is busy (load ${about.loadAtStart.toFixed(1)}).`);

function record(
  engine: string,
  method: string,
  operation: Sample['operation'],
  megabytes: number,
  ms: number,
): void {
  const same = (s: Sample): boolean =>
    s.engine === engine &&
    s.method === method &&
    s.operation === operation &&
    s.megabytes === megabytes;
  const entry = samples.find(same);
  if (entry) entry.ms.push(ms);
  else samples.push({ engine, method, operation, megabytes, ms: [ms] });
}

const folder = await mkdtemp(join(tmpdir(), 'sealhand-bench-'));
const site = await serve(await buildPage());
try {
  const fixtures: { fixture: Fixture; megabytes: number; runs: number }[] = [];
  for (const { megabytes, runs } of PLAN.sizes) {
    fixtures.push({ fixture: await prepare(folder, megabytes), megabytes, runs });
  }
  const [smallest] = fixtures;
  if (!smallest) throw new Error('The plan has no sizes');

  for (const engine of PLAN.engines) {
    await withBrowser(engine, site.url, async (measure, version) => {
      versions[engine] = version;
      for (const { fixture, megabytes, runs } of fixtures) {
        // Taking turns spreads a slow moment, or a computer getting warm, over all methods.
        for (let i = 0; i < runs; i++) {
          for (const operation of ['encrypt', 'decrypt'] as const) {
            for (const method of METHODS) {
              record(
                engine,
                method,
                operation,
                megabytes,
                await measure(method, operation, fixture),
              );
            }
            if (AGE && engine === PLAN.engines[0]) {
              record(
                'native',
                'age',
                operation,
                megabytes,
                await timeProgram(AGE, ageArguments(fixture, operation)),
              );
            }
          }
        }
      }
      for (let i = 0; i < PLAN.passwordRuns; i++) {
        for (const method of ['sealhand', 'hat'] as const) {
          record(
            engine,
            method,
            'password',
            0,
            await measure(method, 'password', smallest.fixture),
          );
        }
      }
    });
    say(`${engine} done`);
  }
  if (AGE) versions.age = run(AGE, '--version');

  if (PLAN.memory) {
    const { megabytes, runs } = PLAN.memory;
    const fixture = await prepare(folder, megabytes);
    const keep = (
      engine: string,
      method: string,
      operation: 'encrypt' | 'decrypt',
      peakBytes: number[],
    ) => {
      memory.push({ engine, method, operation, megabytes, peakBytes });
    };
    for (const operation of ['encrypt', 'decrypt'] as const) {
      for (const engine of PLAN.engines) {
        for (const method of METHODS) {
          const peaks: number[] = [];
          for (let i = 0; i < runs; i++) {
            // A new browser each time, or memory kept from the run before would hide the need for it.
            peaks.push(
              await withBrowser(engine, site.url, (measure) =>
                peakMemory(async () => {
                  record(
                    engine,
                    method,
                    operation,
                    megabytes,
                    await measure(method, operation, fixture),
                  );
                }),
              ),
            );
          }
          keep(engine, method, operation, peaks);
        }
      }
      if (AGE) {
        const peaks: number[] = [];
        for (let i = 0; i < runs; i++) {
          peaks.push(
            await peakMemory(async () => {
              const ms = await timeProgram(AGE, ageArguments(fixture, operation));
              record('native', 'age', operation, megabytes, ms);
            }),
          );
        }
        keep('native', 'age', operation, peaks);
      }
      say(`memory ${operation} done`);
    }
  }
} finally {
  site.close();
  await rm(folder, { recursive: true });
}

say(`\n${about.cpu}, ${about.cores} threads, ${about.memoryGiB} GiB, ${about.system}`);
say(
  `Password: Sealhand ${PASSWORD_PARAMS.memory / 1024} MiB and ${PASSWORD_PARAMS.iterations} passes, hat.sh 64 MiB and 2 passes\n`,
);
say('where     method     operation     MB  median ms     p95 ms   MB/s  runs');
for (const { engine, method, operation, megabytes, ms } of samples) {
  const [median, p95] = [percentile(ms, 0.5), percentile(ms, 0.95)];
  const speed = megabytes ? ((megabytes * 1000) / median).toFixed(0) : '-';
  say(
    [
      engine.padEnd(9),
      method.padEnd(10),
      operation.padEnd(9),
      String(megabytes).padStart(5),
      median.toFixed(1).padStart(10),
      p95.toFixed(1).padStart(10),
      speed.padStart(6),
      String(ms.length).padStart(5),
    ].join(' '),
  );
}
for (const { engine, method, operation, megabytes, peakBytes } of memory) {
  say(
    `memory ${engine} ${method} ${operation} ${megabytes} MB: ${(percentile(peakBytes, 0.5) / MB).toFixed(0)} MB`,
  );
}

if (FULL) {
  const results: Results = {
    date: new Date().toISOString().slice(0, 10),
    commit: run('git', 'rev-parse', '--short=12', 'HEAD'),
    changed:
      run('git', 'status', '--porcelain', '--', join(here, '../packages/crypto'), here) !== '',
    machine: about,
    versions,
    samples: samples.map((s) => ({ ...s, ms: s.ms.map((ms) => Math.round(ms * 10) / 10) })),
    memory,
  };
  await writeFile(join(here, 'results/published.json'), `${JSON.stringify(results)}\n`);
  say('\nWritten to bench/results/published.json. Now run: pnpm bench:docs');
}
