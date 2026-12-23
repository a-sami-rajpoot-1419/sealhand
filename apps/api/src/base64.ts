import { base64urlnopad } from '@scure/base';

export const decode = (value: string): Uint8Array => base64urlnopad.decode(value);
export const encode = (value: Uint8Array): string => base64urlnopad.encode(value);

/** Splits joined 32-byte hashes. */
export function encodeHashes(joined: Uint8Array | null): string[] {
  const count = (joined?.length ?? 0) / 32;
  return Array.from({ length: count }, (_, i) =>
    encode((joined ?? new Uint8Array()).subarray(i * 32, (i + 1) * 32)),
  );
}
