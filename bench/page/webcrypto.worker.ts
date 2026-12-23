import { answer } from './job.ts';

const PIECE = 1024 * 1024;
const TAG = 16;

/**
 * The browser's own AES-256-GCM, 1 MiB at a time. It is no file format and lacks what one needs, such
 * as noticing a missing end. It shows how fast this browser could be.
 */
answer(async ({ operation, file, keys }) => {
  if (!file) throw new Error('No file');
  const raw = Uint8Array.from(atob(keys.aesKey), (character) => character.charCodeAt(0));
  const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
  const step = operation === 'encrypt' ? PIECE : PIECE + TAG;
  let bytes = 0;
  for (let at = 0, index = 0; at < file.size; at += step, index++) {
    const iv = new Uint8Array(12);
    new DataView(iv.buffer).setUint32(8, index);
    const piece = await file.slice(at, at + step).arrayBuffer();
    const run = operation === 'encrypt' ? 'encrypt' : 'decrypt';
    bytes += (await crypto.subtle[run]({ name: 'AES-GCM', iv }, key, piece)).byteLength;
  }
  return bytes;
});
