import { AppError, type ErrorCode } from '@sealhand/shared';
import postgres from 'postgres';

export type Sql = postgres.Sql;

const CODES: Record<string, ErrorCode> = {
  SH400: 'bad_request',
  SH401: 'unauthenticated',
  SH403: 'forbidden',
  SH404: 'not_found',
  SH409: 'conflict',
  SH410: 'gone',
  SH413: 'too_large',
  SH420: 'rate_limited',
  SH429: 'quota_exceeded',
  SH430: 'inbox_full',
  SH451: 'blocked',
  SH507: 'at_capacity',
};

/**
 * Lost connection, deadlock, out of connections or space, and stopped or timed out: the request was
 * fine and may work in a moment.
 */
const BUSY = /^(08|40|53|57)/;

/** Hyperdrive keeps the real pool, so each request opens one cheap connection to it. */
export function connect(connectionString: string): Sql {
  return postgres(connectionString, {
    max: 1,
    fetch_types: false,
    connect_timeout: 5,
    connection: { statement_timeout: 5000 },
  });
}

/** Runs one database function, turning its declared failures into public error codes. */
export async function call<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (cause) {
    // Decoding a parameter can already have found something wrong with the request.
    if (cause instanceof AppError) throw cause;
    if (cause instanceof postgres.PostgresError) {
      const code = CODES[cause.code];
      if (code) throw new AppError(code, { cause });
      // A value broke a column rule that request validation should also have caught.
      if (cause.code.startsWith('22') || cause.code === '23514') {
        throw new AppError('bad_request', { cause });
      }
      throw new AppError(BUSY.test(cause.code) ? 'unavailable' : 'internal', { cause });
    }
    throw new AppError('unavailable', { cause });
  }
}
