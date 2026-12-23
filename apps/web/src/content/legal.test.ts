import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AGREEMENTS, LEGAL_VERSIONS } from '@sealhand/shared';
import { expect, it } from 'vitest';
import { LEGAL } from './legal';
import { fillIn } from './site';

const MIGRATIONS = join(import.meta.dirname, '../../../../supabase/migrations');

function published(): Map<string, { version: string; hash: string; agreement: boolean }> {
  const row = /\('([\w-]+)', '(\d{4}-\d{2}-\d{2})', '([0-9a-f]{64})', (true|false)\)/g;
  const all = new Map<string, { version: string; hash: string; agreement: boolean }>();
  for (const file of readdirSync(MIGRATIONS).sort()) {
    const sql = readFileSync(join(MIGRATIONS, file), 'utf8');
    for (const [, id = '', version = '', hash = '', agreement] of sql.matchAll(row)) {
      all.set(id, { version, hash, agreement: agreement === 'true' });
    }
  }
  return all;
}

it('no legal text differs from the version the database knows', () => {
  const now = LEGAL.map((document) => [
    document.id,
    {
      version: LEGAL_VERSIONS[document.id],
      hash: createHash('sha256').update(JSON.stringify(document)).digest('hex'),
      agreement: AGREEMENTS.some((id) => id === document.id),
    },
  ]);
  expect(Object.fromEntries(now)).toEqual(Object.fromEntries(published()));
  expect(LEGAL.map(({ id }) => id).sort()).toEqual(Object.keys(LEGAL_VERSIONS).sort());
});

it('every {detail} in a legal text exists', () => {
  expect(fillIn(JSON.stringify(LEGAL))).not.toMatch(/\{\w+\}/);
});
