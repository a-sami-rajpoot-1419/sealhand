import { AppError } from '@sealhand/shared';
import { base64urlnopad } from '@scure/base';

/** The schemas check the characters, but text can still have a length that no bytes encode to. */
export function decode(value: string): Uint8Array {
  try {
    return base64urlnopad.decode(value);
  } catch {
    throw new AppError('bad_request');
  }
}

export const encode = (value: Uint8Array): string => base64urlnopad.encode(value);

/** Splits joined 32-byte hashes. */
export function encodeHashes(joined: Uint8Array | null): string[] {
  const count = (joined?.length ?? 0) / 32;
  return Array.from({ length: count }, (_, i) =>
    encode((joined ?? new Uint8Array()).subarray(i * 32, (i + 1) * 32)),
  );
}
