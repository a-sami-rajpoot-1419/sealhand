/** The public receipt log. It holds only hashes, so anyone may read it. */
import {
  type listCheckpointsResponse,
  LOG_PAGE,
  logPosition,
  type readLogResponse,
} from '@sealhand/shared';
import { Hono } from 'hono';
import type { z } from 'zod';
import type { AppEnv } from '../app.ts';
import { encode, encodeHashes } from '../base64.ts';
import { call } from '../db.ts';
import { limit, parse, senderHash } from '../guard.ts';
import { services } from '../services.ts';

const CHECKPOINTS = 50;

export const receipts = new Hono<AppEnv>()
  .get('/checkpoints', async (c) => {
    const config = c.get('config');
    const before = c.req.query('before');
    const seq = before === undefined ? null : parse(logPosition, before);
    const { sql } = services(config);
    await limit(sql, await senderHash(c.req.raw, config.HASH_KEY), 'log.read');
    const rows = await call(
      () => sql<{ seq: string; head: Uint8Array; created_at: Date }[]>`
        select * from api.list_checkpoints(${seq}, ${CHECKPOINTS})`,
    );
    return c.json<z.infer<typeof listCheckpointsResponse>>({
      checkpoints: rows.map((row) => ({
        seq: Number(row.seq),
        head: encode(row.head),
        createdAt: row.created_at.toISOString(),
      })),
    });
  })

  .get('/log', async (c) => {
    const config = c.get('config');
    const after = parse(logPosition, c.req.query('after') ?? '0');
    const { sql } = services(config);
    await limit(sql, await senderHash(c.req.raw, config.HASH_KEY), 'log.read');
    const [row] = await call(
      () => sql<{ entries: Uint8Array | null }[]>`
        select api.read_log(${after}, ${LOG_PAGE}) as entries`,
    );
    const reply = { entries: encodeHashes(row?.entries ?? null) };
    return c.json<z.infer<typeof readLogResponse>>(reply);
  });
