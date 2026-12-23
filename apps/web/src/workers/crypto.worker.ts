import {
  createLink,
  CryptoError,
  decryptFile,
  decryptMetadata,
  encryptFile,
  fromBase64Url,
  linkKeys,
  LOCK_HEADER_BYTES,
  lockedWith,
  lockWithPassword,
  newSalt,
  openLink,
  passwordKeys,
  toBase64Url,
  unlockWithPassword,
} from '@sealhand/crypto';
import { PING } from './operations';
import type {
  Input,
  LocalFile,
  OperationName,
  Output,
  WorkerReply,
  WorkerRequest,
} from './operations';

type ByteStream = ReadableStream<Uint8Array>;

const post = (reply: WorkerReply): void => {
  self.postMessage(reply);
};

/** Reports how much of the input has been read. */
function counted(source: Blob): ByteStream {
  let bytes = 0;
  return source.stream().pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        bytes += chunk.length;
        post({ kind: 'progress', bytes });
        controller.enqueue(chunk);
      },
    }),
  );
}

const toBlob = (stream: ByteStream): Promise<Blob> =>
  new Response(stream as ReadableStream<Uint8Array<ArrayBuffer>>).blob();

/** The person stopped the download in the browser's own list. */
class Cancelled extends Error {}

/** Answers each "pull" from the download with one piece, so nothing piles up in memory. */
function sendTo(port: MessagePort, stream: ByteStream): Promise<void> {
  const reader = stream.getReader();
  return new Promise((resolve, reject) => {
    const next = async (): Promise<void> => {
      const { done, value } = await reader.read();
      if (done) {
        port.postMessage({ end: true });
        resolve();
        return;
      }
      // Copied, because the bytes may be a view into a larger buffer still in use.
      const chunk = value.slice();
      port.postMessage({ chunk }, [chunk.buffer]);
    };
    const fail = (error: unknown): void => {
      port.postMessage({ error: true });
      reject(error instanceof Error ? error : new Error('stream failed'));
    };
    port.onmessage = ({ data }: MessageEvent<'pull' | 'cancel'>) => {
      if (data === 'pull') next().catch(fail);
      else fail(new Cancelled());
    };
  });
}

async function deliver(stream: ByteStream, port: MessagePort | null): Promise<Blob | null> {
  // The password is right and output is coming, so the page can start the download now.
  post({ kind: 'started' });
  if (!port) return toBlob(stream);
  await sendTo(port, stream);
  return null;
}

const operations: { [N in OperationName]: (input: Input<N>) => Promise<Output<N>> } = {
  async seal({ file, password }) {
    const salt = newSalt();
    const link = await createLink(password === null ? undefined : { password, salt });
    const info = { name: file.name, type: file.type };
    const encrypted = await encryptFile(counted(file), info, link.keys.recipient);
    const body = await toBlob(encrypted.stream);
    return {
      id: link.shareId,
      secret: link.secret,
      tokens: link.tokens,
      passwordSalt: password === null ? null : toBase64Url(salt),
      sealedIdentity: toBase64Url(link.sealedIdentity),
      sealedMetadata: toBase64Url(await encrypted.metadata),
      digest: fromBase64Url(await encrypted.digest),
      body,
    };
  },

  linkKeys: ({ secret, password }) => linkKeys(secret, password),

  async openDetails({ shareId, wrapKey, sealedIdentity, sealedMetadata }) {
    const { identity } = await openLink(shareId, wrapKey, fromBase64Url(sealedIdentity));
    return { identity, metadata: await decryptMetadata(fromBase64Url(sealedMetadata), identity) };
  },

  async decrypt({ body, identity, metadata }) {
    return toBlob(await decryptFile(counted(body), identity, metadata));
  },

  passwordKeys: ({ password, salt, params }) => passwordKeys(password, salt, params),

  async lock({ file, password, port }: LocalFile) {
    return deliver(await lockWithPassword(counted(file), password), port);
  },

  async unlock({ file, password, port }: LocalFile) {
    const start = new Uint8Array(await file.slice(0, LOCK_HEADER_BYTES).arrayBuffer());
    const kind = lockedWith(start);
    if (kind !== 'password') throw new CryptoError('invalid_input', `locked_with_${kind}`);
    return deliver(await unlockWithPassword(counted(file), password), port);
  },
};

function run<N extends OperationName>(name: N, input: Input<N>): Promise<Output<N>> {
  return operations[name](input);
}

function codeOf(error: unknown): string {
  if (error instanceof Cancelled) return 'cancelled';
  // A file that changed or vanished after it was chosen fails while being read.
  if (!(error instanceof CryptoError)) return 'unreadable';
  return error.message.startsWith('locked_with_') ? error.message : error.code;
}

self.onmessage = ({ data }: MessageEvent<WorkerRequest | typeof PING>) => {
  if (data === PING) {
    post({ kind: 'alive' });
    return;
  }
  run(data.name, data.input).then(
    (output) => {
      post({ kind: 'done', output });
    },
    (error: unknown) => {
      post({ kind: 'failed', code: codeOf(error) });
    },
  );
};
