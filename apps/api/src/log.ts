type Fields = Record<string, string | number | boolean | undefined>;

/** Structured logs. Callers pass only named, non-sensitive fields: never bodies, tokens or URLs. */
export function log(level: 'info' | 'warn' | 'error', event: string, fields: Fields = {}): void {
  // eslint-disable-next-line no-console -- the Workers log sink
  console[level](JSON.stringify({ level, event, ...fields }));
}

/** Follows the cause chain. Database messages can quote user values, so only their code is kept. */
export function describeError(error: unknown): string {
  if (!(error instanceof Error)) return 'non-error thrown';
  const own =
    error.name === 'PostgresError' && 'code' in error
      ? `PostgresError ${String(error.code)}`
      : `${error.name}: ${error.message}`;
  return error.cause === undefined ? own : `${own} <- ${describeError(error.cause)}`;
}
