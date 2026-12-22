import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

const path = new URL('../.env', import.meta.url);

/** Addresses of the local stack, written by scripts/setup-local.sh. */
function read(): NodeJS.Dict<string> {
  try {
    return parseEnv(readFileSync(path, 'utf8'));
  } catch (cause) {
    throw new Error('Run `supabase start`, then `scripts/setup-local.sh`', { cause });
  }
}

const values = read();

export function setting(name: 'SUPABASE_URL' | 'SUPABASE_SECRET_KEY' | 'MAILPIT_URL'): string {
  const value = values[name];
  if (!value) throw new Error(`${name} is missing from e2e/.env. Run scripts/setup-local.sh`);
  return value;
}
