/**
 * Starts the installed Firefox and controls it through Marionette, the protocol of Mozilla's own tests.
 * Playwright cannot load extensions in Firefox.
 */
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, writeFile } from 'node:fs/promises';
import { connect, type Socket } from 'node:net';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const ELEMENT = 'element-6066-11e4-a52e-4f735466cecf';
const START_TRIES = 60;
const COLON = 58;

type Reply = [type: number, id: number, error: { error: string; message: string } | null, unknown];

export interface Firefox {
  downloads: string;
  install: (path: string) => Promise<void>;
  /** Opens a new tab and stays with it. */
  visit: (url: string) => Promise<void>;
  /** Waits for a tab whose address contains this, and goes there. */
  goTo: (part: string) => Promise<string>;
  /** Runs in the current page. The script is the body of an async function. */
  run: (script: string, ...values: unknown[]) => Promise<unknown>;
  /** Runs in the browser itself, which is how its menus can be reached. */
  runInBrowser: (script: string, ...values: unknown[]) => Promise<unknown>;
  chooseFile: (selector: string, path: string) => Promise<void>;
  rightClick: (selector: string) => Promise<void>;
  close: () => Promise<void>;
}

async function dial(port: number): Promise<Socket> {
  for (let attempt = 0; attempt < START_TRIES; attempt++) {
    const socket = connect(port, '127.0.0.1');
    const connected = await once(socket, 'connect').then(
      () => true,
      () => false,
    );
    if (connected) return socket;
    await sleep(500);
  }
  throw new Error('Firefox did not start');
}

export async function startFirefox(folder: string, port: number): Promise<Firefox> {
  const profile = join(folder, 'profile');
  const downloads = join(folder, 'downloads');
  await Promise.all([profile, downloads].map((path) => mkdir(path, { recursive: true })));
  const settings = {
    'marionette.port': port,
    'browser.download.folderList': 2,
    'browser.download.dir': downloads,
    'browser.shell.checkDefaultBrowser': false,
    'datareporting.policy.dataSubmissionEnabled': false,
    'app.update.enabled': false,
  };
  await writeFile(
    join(profile, 'user.js'),
    Object.entries(settings)
      .map(([name, value]) => `user_pref(${JSON.stringify(name)}, ${JSON.stringify(value)});\n`)
      .join(''),
  );
  const child = spawn(
    process.env.FIREFOX_BIN ?? 'firefox',
    ['--headless', '--no-remote', '--marionette', '--remote-allow-system-access'].concat([
      '--profile',
      profile,
    ]),
    { stdio: 'ignore', env: { ...process.env, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: '1' } },
  );
  const socket = await dial(port);

  // Each message is its length, a colon and JSON.
  const waiting = new Map<number, (reply: Reply) => void>();
  let received = Buffer.alloc(0);
  socket.on('data', (data: Buffer) => {
    received = Buffer.concat([received, data]);
    for (;;) {
      const colon = received.indexOf(COLON);
      if (colon < 0) return;
      const end = colon + 1 + Number(received.subarray(0, colon).toString());
      if (received.length < end) return;
      const message = JSON.parse(received.subarray(colon + 1, end).toString()) as unknown;
      received = received.subarray(end);
      // The first message is a greeting and not a reply.
      if (Array.isArray(message)) waiting.get((message as Reply)[1])?.(message as Reply);
    }
  });
  let lastId = 0;
  const call = async (name: string, parameters: object = {}): Promise<unknown> => {
    const id = ++lastId;
    const [, , error, result] = await new Promise<Reply>((resolve) => {
      waiting.set(id, resolve);
      const text = JSON.stringify([0, id, name, parameters]);
      socket.write(`${Buffer.byteLength(text)}:${text}`);
    });
    waiting.delete(id);
    if (error) throw new Error(`${name}: ${error.error}: ${error.message}`);
    return result;
  };
  const valueOf = async (name: string, parameters?: object): Promise<unknown> =>
    ((await call(name, parameters)) as { value: unknown }).value;

  const run = async (script: string, ...values: unknown[]): Promise<unknown> => {
    const wrapped = `const done = arguments[arguments.length - 1];
      (async () => { ${script} })().then((value) => done({ value }), (e) => done({ error: String(e) }));`;
    const reply = (await valueOf('WebDriver:ExecuteAsyncScript', {
      script: wrapped,
      args: values,
      newSandbox: true,
    })) as { value?: unknown; error?: string };
    if (reply.error !== undefined) throw new Error(reply.error);
    return reply.value;
  };

  await call('WebDriver:NewSession', { capabilities: {} });
  await call('WebDriver:SetTimeouts', { script: 30_000, implicit: 10_000 });

  return {
    downloads,
    async install(path) {
      await call('Addon:Install', { path, temporary: true });
    },
    async visit(url) {
      const { handle } = (await call('WebDriver:NewWindow', { type: 'tab', focus: true })) as {
        handle: string;
      };
      await call('WebDriver:SwitchToWindow', { handle });
      await call('WebDriver:Navigate', { url });
    },
    async goTo(part) {
      for (let attempt = 0; attempt < 40; attempt++) {
        const handles = (await call('WebDriver:GetWindowHandles')) as string[];
        // The newest tab first, because several can show the same page.
        for (const handle of handles.toReversed()) {
          await call('WebDriver:SwitchToWindow', { handle });
          const url = await valueOf('WebDriver:GetCurrentURL');
          if (typeof url === 'string' && url.includes(part)) return url;
        }
        await sleep(250);
      }
      throw new Error(`No tab with ${part}`);
    },
    run,
    async runInBrowser(script, ...values) {
      await call('Marionette:SetContext', { value: 'chrome' });
      try {
        return await run(script, ...values);
      } finally {
        await call('Marionette:SetContext', { value: 'content' });
      }
    },
    async chooseFile(selector, path) {
      const element = (await valueOf('WebDriver:FindElement', {
        using: 'css selector',
        value: selector,
      })) as Record<string, string>;
      await call('WebDriver:ElementSendKeys', { id: element[ELEMENT], text: path });
    },
    async rightClick(selector) {
      const [x, y] = (await run(
        `const box = document.querySelector(arguments[0]).getBoundingClientRect();
         return [Math.round(box.x + 8), Math.round(box.y + 8)];`,
        selector,
      )) as [number, number];
      const actions = [
        { type: 'pointerMove', x, y },
        { type: 'pointerDown', button: 2 },
        { type: 'pointerUp', button: 2 },
      ];
      await call('WebDriver:PerformActions', {
        actions: [{ type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' }, actions }],
      });
    },
    async close() {
      const ended = once(child, 'exit');
      socket.destroy();
      child.kill();
      await ended;
    },
  };
}
