type Fields = Record<string, string | number | boolean | undefined>;

/** Structured logs. Callers pass only named, non-sensitive fields: never bodies, tokens or URLs. */
export function log(level: 'info' | 'warn' | 'error', event: string, fields: Fields = {}): void {
  // eslint-disable-next-line no-console -- the Workers log sink
  console[level](JSON.stringify({ level, event, ...fields }));
}

export function describeError(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message}` : 'non-error thrown';
}
