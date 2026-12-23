import { call } from './db.ts';
import type { Config } from './env.ts';
import { describeError, log } from './log.ts';
import { type Services, services } from './services.ts';
import { partKey } from './storage.ts';

/**
 * One storage request deletes them all, so a run stays inside the platform's limits. A file has up to
 * 11 parts, which keeps that request under 1000 names.
 */
const BATCH = 90;

export async function cleanup(deps: Services): Promise<{ deleted: number; failed: number }> {
  const { sql, blobs } = deps;
  const due = await call(
    () => sql<{ id: string; part_count: number }[]>`select * from api.expired_shares(${BATCH})`,
  );
  let deleted = 0;
  if (due.length > 0) {
    try {
      await blobs.delete(
        due.flatMap(({ id, part_count: parts }) =>
          Array.from({ length: parts }, (_, part) => partKey(id, part)),
        ),
      );
      const ids = JSON.stringify(due.map(({ id }) => id));
      await call(
        () =>
          sql`select api.confirm_deleted(id) from jsonb_array_elements_text(${ids}::text::jsonb) id`,
      );
      deleted = due.length;
    } catch (error) {
      // They stay listed and are tried again on the next run. The upkeep below must still happen.
      log('error', 'cleanup_failed', { error: describeError(error) });
    }
  }
  await call(() => sql`select api.prune()`);
  await call(() => sql`select upkeep.forget_unfinished_sign_ups()`);
  await call(() => sql`select api.make_checkpoint()`);
  return { deleted, failed: due.length - deleted };
}

export async function runCleanup(config: Config): Promise<void> {
  const result = await cleanup(services(config));
  log(result.failed > 0 ? 'error' : 'info', 'cleanup_finished', result);
}
