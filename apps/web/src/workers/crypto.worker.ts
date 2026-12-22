import {
  createLink,
  CryptoError,
  encryptFile,
  fromBase64Url,
  type LinkTokens,
  newSalt,
  toBase64Url,
} from '@sealhand/crypto';

export interface SealRequest {
  kind: 'seal';
  file: File;
  password: string | null;
}

export interface SealedShare {
  id: string;
  secret: Uint8Array<ArrayBuffer>;
  tokens: LinkTokens;
  passwordSalt: string | null;
  sealedIdentity: string;
  sealedMetadata: string;
  digest: Uint8Array<ArrayBuffer>;
  body: Blob;
}

export type WorkerRequest = SealRequest;
export type WorkerReply =
  | { kind: 'progress'; bytes: number }
  | { kind: 'done'; result: SealedShare }
  | { kind: 'failed'; code: string };

const post = (reply: WorkerReply): void => {
  self.postMessage(reply);
};

async function sealFile({ file, password }: SealRequest): Promise<SealedShare> {
  const salt = newSalt();
  const link = await createLink(password === null ? undefined : { password, salt });
  let read = 0;
  const counted = file.stream().pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        read += chunk.length;
        post({ kind: 'progress', bytes: read });
        controller.enqueue(chunk);
      },
    }),
  );
  const info = { name: file.name, type: file.type };
  const encrypted = await encryptFile(counted, info, link.keys.recipient);
  const body = await new Response(
    encrypted.stream as ReadableStream<Uint8Array<ArrayBuffer>>,
  ).blob();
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
}

self.onmessage = ({ data }: MessageEvent<WorkerRequest>) => {
  sealFile(data).then(
    (result) => {
      post({ kind: 'done', result });
    },
    (error: unknown) => {
      // A file that changed or vanished after it was chosen fails while being read.
      post({ kind: 'failed', code: error instanceof CryptoError ? error.code : 'unreadable' });
    },
  );
};
