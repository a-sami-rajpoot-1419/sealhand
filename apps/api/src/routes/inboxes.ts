/** What a stranger with an inbox link can do. The parts are then uploaded like any other file. */
import {
  AppError,
  createInboxItemRequest,
  type createShareResponse,
  type inboxResponse,
  partCount,
  shareId,
} from '@sealhand/shared';
import { Hono } from 'hono';
import type { z } from 'zod';
import type { AppEnv } from '../app.ts';
import { decode } from '../base64.ts';
import { call } from '../db.ts';
import { limit, parse, readJson, senderHash } from '../guard.ts';
import { hashToken } from '../hash.ts';
import { services } from '../services.ts';

export const inboxes = new Hono<AppEnv>()
  .get('/:id', async (c) => {
    const config = c.get('config');
    const id = parse(shareId, c.req.param('id'));
    const { sql } = services(config);
    await limit(sql, await senderHash(c.req.raw, config.HASH_KEY), 'inbox.find');
    const [row] = await call(
      () => sql<{ recipient: string | null }[]>`select api.find_inbox(${id}) as recipient`,
    );
    if (!row?.recipient) throw new AppError('not_found');
    return c.json<z.infer<typeof inboxResponse>>({ recipient: row.recipient });
  })

  .post('/:id/items', async (c) => {
    const config = c.get('config');
    const inbox = parse(shareId, c.req.param('id'));
    const body = await readJson(c.req.raw, createInboxItemRequest);
    const [sender, manage] = await Promise.all([
      senderHash(c.req.raw, config.HASH_KEY),
      hashToken(body.manageToken),
    ]);
    const { sql } = services(config);
    await limit(sql, sender, 'share.create');
    const [row] = await call(
      () => sql<{ expires_at: Date }[]>`
        select api.create_inbox_item(${body.id}, ${inbox}, ${sender}, ${manage},
          ${decode(body.sealedIdentity)}, ${body.size}, ${partCount(body.size)}) as expires_at`,
    );
    if (!row) throw new AppError('internal');
    const reply = { expiresAt: row.expires_at.toISOString() };
    return c.json<z.infer<typeof createShareResponse>>(reply, 201);
  });
