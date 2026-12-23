import { call } from './db.ts';
import type { Config } from './env.ts';
import { describeError, log } from './log.ts';
import { type Services, services } from './services.ts';
import { partKey } from './storage.ts';

/** Small enough to stay inside the platform's limit on outgoing requests per run. */
const BATCH = 15;

export async function cleanup(deps: Services): Promise<{ deleted: number; failed: number }> {
  const { sql, blobs } = deps;
  const due = await call(
    () => sql<{ id: string; part_count: number }[]>`select * from api.expired_shares(${BATCH})`,
  );
  let deleted = 0;
  let failed = 0;
  for (const share of due) {
    try {
      const keys = Array.from({ length: share.part_count }, (_, part) => partKey(share.id, part));
      await blobs.delete(keys);
      await call(() => sql`select api.confirm_deleted(${share.id})`);
      deleted++;
    } catch (error) {
      // One bad file must not block the rest. It stays listed and is retried on the next run.
      failed++;
      log('error', 'cleanup_failed', { error: describeError(error) });
    }
  }
  await call(() => sql`select api.prune()`);
  await call(() => sql`select api.make_checkpoint()`);
  return { deleted, failed };
}

export async function runCleanup(config: Config): Promise<void> {
  const result = await cleanup(services(config));
  log(result.failed > 0 ? 'error' : 'info', 'cleanup_finished', result);
}
