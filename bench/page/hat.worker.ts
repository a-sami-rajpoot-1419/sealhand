import { answer, drain, type Job } from './job.ts';

/**
 * Runs hat.sh's own service worker script and talks to it as its page does. run.ts fetches it and takes
 * out only its fixed waits. Here it lives in an ordinary worker, so the few things only a service worker has are supplied.
 */
type Message = { cmd: string } & Record<string, unknown>;
type Handler = (event: object) => void;
const handlers = new Map<string, Handler>();
const ready = Promise.withResolvers<undefined>();
const listen = self.addEventListener.bind(self) as (type: string, handler: Handler) => void;
Object.assign(self, {
  addEventListener: (type: string, handler: Handler) => {
    handlers.set(type, handler);
    // It starts listening once libsodium has loaded.
    if (type === 'message') ready.resolve(undefined);
  },
});
await import('hat.sh/sw');
await ready.promise;
Object.assign(self, { addEventListener: listen });

const ask = (message: Message): Promise<string> =>
  new Promise((resolve) => {
    const source = {
      postMessage: ({ reply }: { reply: string }) => {
        resolve(reply);
      },
    };
    handlers.get('message')?.({ data: message, source });
  });

async function expectReply(message: Message, reply: string): Promise<void> {
  const got = await ask(message);
  if (got !== reply) throw new Error(`hat.sh said ${got}, not ${reply}`);
}

function output(): Promise<number> {
  const response = Promise.withResolvers<Response>();
  handlers.get('fetch')?.({
    request: { url: `${location.origin}/file` },
    respondWith: response.resolve,
  });
  return response.promise.then(({ body }) => (body ? drain(body) : 0));
}

// From src/config/Constants.js in hat.sh.
const PIECE = 64 * 1024 * 1024;
const EXTRA = 17;
const [SIGNATURE, SALT, HEADER] = [11, 16, 24];

async function work({ operation, file, keys: { password } }: Job): Promise<number> {
  if (operation === 'password' || !file) {
    await expectReply({ cmd: 'requestEncryption', password }, 'keysGenerated');
    return 0;
  }
  const encrypting = operation === 'encrypt';
  const read = (from: number, to: number): Promise<ArrayBuffer> =>
    file.slice(from, to).arrayBuffer();
  const start = encrypting ? 0 : SIGNATURE + SALT + HEADER;
  const step = encrypting ? PIECE : PIECE + EXTRA;
  if (encrypting) {
    await expectReply({ cmd: 'requestEncryption', password }, 'keysGenerated');
  } else {
    const signature = await read(0, SIGNATURE);
    const salt = await read(SIGNATURE, SIGNATURE + SALT);
    const header = await read(SIGNATURE + SALT, start);
    const message = { cmd: 'requestDecryption', password, signature, salt, header };
    await expectReply(message, 'decKeysGenerated');
  }
  const bytes = output();
  const verb = encrypting ? 'encrypt' : 'decrypt';
  for (let at = start; at < file.size; at += step) {
    const last = at + step >= file.size;
    const cmd = at === start ? `${verb}FirstChunk` : `${verb}RestOfChunks`;
    const reply = `${last ? '' : 'continue'}${last ? verb : verb.replace(/^./, (c) => c.toUpperCase())}ion${last ? 'Finished' : ''}`;
    await expectReply({ cmd, chunk: await read(at, at + step), last }, reply);
  }
  return bytes;
}

answer(work);
