export type CryptoErrorCode = 'wrong_key' | 'corrupt' | 'invalid_input' | 'bad_signature';

/** Messages never include keys, passwords or file content. */
export class CryptoError extends Error {
  override readonly name = 'CryptoError';
  readonly code: CryptoErrorCode;

  constructor(code: CryptoErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.code = code;
  }
}
