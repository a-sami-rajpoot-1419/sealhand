/** What the crypto worker can do. Imported by both sides, so their messages cannot drift apart. */
import type {
  Bytes,
  FileMetadata,
  LinkKeys,
  InboxNote,
  LinkPassword,
  PasswordKeys,
  PasswordParams,
  PaymentDetails,
} from '@sealhand/crypto';

export interface SealedShare {
  id: string;
  secret: Bytes;
  tokens: { linkToken: string; accessToken: string };
  passwordSalt: string | null;
  sealedIdentity: string;
  sealedMetadata: string;
  digest: Bytes;
  body: Blob;
  /** Checks receipts for this file. */
  receiptKey: string;
}

export interface SealedPayment extends SealedShare {
  words: string[];
}

export interface SealedInboxItem {
  id: string;
  sealedIdentity: string;
  sealedMetadata: string;
  digest: Bytes;
  body: Blob;
}

export interface OpenedInboxItem {
  identity: string;
  metadata: FileMetadata;
  note: InboxNote;
}

export interface Operations {
  seal: { input: { file: File; password: string | null }; output: SealedShare };
  sealPayment: {
    input: { details: PaymentDetails; signingSeed: Bytes; password: string | null };
    output: SealedPayment;
  };
  sealForInbox: {
    input: { file: File; recipient: string; note: InboxNote };
    output: SealedInboxItem;
  };
  /** Null for an item that cannot be read, so one bad item does not hide the others. */
  openInbox: {
    input: {
      items: { id: string; sealedIdentity: string; sealedMetadata: string }[];
      identity: string;
    };
    output: (OpenedInboxItem | null)[];
  };
  confirmationWords: { input: { publicKey: Bytes; payload: Bytes }; output: string[] };
  linkKeys: { input: { secret: Bytes; password?: LinkPassword }; output: LinkKeys };
  openDetails: {
    input: { shareId: string; wrapKey: Bytes; sealedIdentity: string; sealedMetadata: string };
    output: { identity: string; metadata: FileMetadata };
  };
  decrypt: { input: { body: Blob; identity: string; metadata: FileMetadata }; output: Blob };
  passwordKeys: {
    input: { password: string; salt: Bytes; params?: PasswordParams };
    output: PasswordKeys;
  };
  /** Sends the result to `port` piece by piece, or returns it whole when there is no port. */
  lock: { input: LocalFile; output: Blob | null };
  unlock: { input: LocalFile; output: Blob | null };
}

export interface LocalFile {
  file: File;
  password: string;
  port: MessagePort | null;
}

export type OperationName = keyof Operations;
export type Input<N extends OperationName> = Operations[N]['input'];
export type Output<N extends OperationName> = Operations[N]['output'];

export interface WorkerRequest {
  name: OperationName;
  input: Input<OperationName>;
}

/** The worker answers this between steps of its work. A frozen one cannot. */
export const PING = 'ping';

export type WorkerReply =
  | { kind: 'alive' }
  | { kind: 'progress'; bytes: number }
  | { kind: 'started' }
  | { kind: 'done'; output: Output<OperationName> }
  | { kind: 'failed'; code: string };
