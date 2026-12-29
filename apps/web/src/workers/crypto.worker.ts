import {
  confirmationWords,
  createInboxItem,
  createLink,
  CryptoError,
  decryptFile,
  decryptMetadata,
  encryptFile,
  type FileInfo,
  fromBase64Url,
  linkKeys,
  LOCK_HEADER_BYTES,
  lockedWith,
  lockWithPassword,
  type NewLink,
  newSalt,
  openInboxItem,
  openLink,
  passwordKeys,
  PAYMENT_TYPE,
  readFile,
  receiptKey,
  signingKeyFrom,
  signPayment,
  toBase64Url,
  unlockWithPassword,
} from '@sealhand/crypto';
import { PING } from './operations';
import type {
  Input,
  LocalFile,
  OperationName,
  Output,
  SealedShare,
  WorkerReply,
  WorkerRequest,
} from './operations';

type ByteStream = ReadableStream<Uint8Array>;

const post = (reply: WorkerReply): void => {
  self.postMessage(reply);
};

/** Reports how much of the input has been read. */
const counted = (source: Blob): ByteStream =>
  readFile(source, (bytes) => {
    post({ kind: 'progress', bytes });
  });

/**
 * Chromium and Firefox hide why a stream failed, and a damaged file would not be named as such. So a
 * failure ends the stream early here, and is thrown afterwards instead of returning what there was.
 */
async function toBlob(stream: ByteStream): Promise<Blob> {
  const reader = (stream as ReadableStream<Uint8Array<ArrayBuffer>>).getReader();
  const failures: unknown[] = [];
  const watched = new ReadableStream<Uint8Array<ArrayBuffer>>({
    async pull(controller) {
      try {
        const { done, value } = await reader.read();
        if (done) controller.close();
        else controller.enqueue(value);
      } catch (error) {
        failures.push(error);
        controller.close();
      }
    },
    cancel: (reason) => reader.cancel(reason),
  });
  const blob = await new Response(watched).blob();
  if (failures.length > 0) throw failures[0];
  return blob;
}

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

type Link = NewLink & { passwordSalt: string | null };

async function newLink(password: string | null): Promise<Link> {
  if (password === null) return { ...(await createLink()), passwordSalt: null };
  const salt = newSalt();
  return { ...(await createLink({ password, salt })), passwordSalt: toBase64Url(salt) };
}

async function encryptTo(recipient: string, source: ByteStream, info: FileInfo) {
  const encrypted = await encryptFile(source, info, recipient);
  const body = await toBlob(encrypted.stream);
  return {
    sealedMetadata: toBase64Url(await encrypted.metadata),
    digest: fromBase64Url(await encrypted.digest),
    body,
  };
}

async function sealInto(link: Link, source: ByteStream, info: FileInfo): Promise<SealedShare> {
  const [sealed, { publicKey }] = await Promise.all([
    encryptTo(link.keys.recipient, source, info),
    receiptKey(link.keys.identity),
  ]);
  return {
    id: link.shareId,
    secret: link.secret,
    tokens: link.tokens,
    passwordSalt: link.passwordSalt,
    sealedIdentity: toBase64Url(link.sealedIdentity),
    receiptKey: toBase64Url(publicKey),
    ...sealed,
  };
}

const operations: { [N in OperationName]: (input: Input<N>) => Promise<Output<N>> } = {
  async seal({ file, password }) {
    const link = await newLink(password);
    return sealInto(link, counted(file), { name: file.name, type: file.type });
  },

  async sealPayment({ details, signingSeed, password }) {
    const link = await newLink(password);
    const key = signingKeyFrom(signingSeed);
    const { file, payload } = signPayment(key, link.shareId, details);
    const info = { name: 'payment details', type: PAYMENT_TYPE };
    const [sealed, words] = await Promise.all([
      sealInto(link, readFile(new Blob([file])), info),
      confirmationWords(key.publicKey, payload),
    ]);
    return { ...sealed, words };
  },

  async sealForInbox({ file, recipient, note }) {
    const item = await createInboxItem(recipient, note);
    const info = { name: file.name, type: file.type };
    const sealed = await encryptTo(item.keys.recipient, counted(file), info);
    return { id: item.shareId, sealedIdentity: toBase64Url(item.sealedIdentity), ...sealed };
  },

  openInbox: ({ items, identity }) =>
    Promise.all(
      items.map(async ({ id, sealedIdentity, sealedMetadata }) => {
        try {
          const { keys, note } = await openInboxItem(id, fromBase64Url(sealedIdentity), identity);
          const metadata = await decryptMetadata(fromBase64Url(sealedMetadata), keys.identity);
          return { identity: keys.identity, metadata, note };
        } catch {
          // Anyone can send here, so a damaged item is expected. The list says it is unreadable.
          return null;
        }
      }),
    ),

  confirmationWords: ({ publicKey, payload }) => confirmationWords(publicKey, payload),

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
