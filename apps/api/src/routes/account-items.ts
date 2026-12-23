/** A signed-in person's inbox, receipts and confirmed payees. */
import {
  addPayeeRequest,
  type ListInboxResponse,
  type listPayeesResponse,
  type ListReceiptsResponse,
  type myInboxResponse,
  type openInboxItemResponse,
  setInboxRequest,
  shareId,
} from '@sealhand/shared';
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../app.ts';
import { decode, encode, encodeHashes } from '../base64.ts';
import { call } from '../db.ts';
import { parse, readJson } from '../guard.ts';
import { hashToken } from '../hash.ts';
import { services } from '../services.ts';
import { requireSession } from '../session.ts';

/** Each item brings about 5 KB of sealed keys and details with it. */
const PAGE = 20;

export const accountItems = new Hono<AppEnv>()
  .get('/inbox', async (c) => {
    const session = await requireSession(c);
    const { sql } = services(c.get('config'));
    const [row] = await call(
      () => sql<{ id: string | null }[]>`select api.get_inbox(${session}) as id`,
    );
    return c.json<z.infer<typeof myInboxResponse>>({ id: row?.id ?? null });
  })

  .put('/inbox', async (c) => {
    const { id } = await readJson(c.req.raw, setInboxRequest);
    const session = await requireSession(c);
    const { sql } = services(c.get('config'));
    await call(() => sql`select api.set_inbox(${session}, ${id})`);
    return c.body(null, 204);
  })

  .delete('/inbox', async (c) => {
    const session = await requireSession(c);
    const { sql } = services(c.get('config'));
    await call(() => sql`select api.remove_inbox(${session})`);
    return c.body(null, 204);
  })

  .get('/inbox/items', async (c) => {
    const session = await requireSession(c);
    const before = parse(z.iso.datetime().nullable(), c.req.query('before') ?? null);
    const { sql } = services(c.get('config'));
    const rows = await call(
      () =>
        sql<
          {
            id: string;
            sealed_identity: Uint8Array;
            sealed_metadata: Uint8Array;
            size_bytes: string;
            opens: number;
            created_at: Date;
            expires_at: Date;
          }[]
        >`select * from api.list_inbox(${session}, ${before}, ${PAGE})`,
    );
    const items = rows.map((row) => ({
      id: row.id,
      sealedIdentity: encode(row.sealed_identity),
      sealedMetadata: encode(row.sealed_metadata),
      size: Number(row.size_bytes),
      opens: row.opens,
      createdAt: row.created_at.toISOString(),
      expiresAt: row.expires_at.toISOString(),
    }));
    const next = items.length === PAGE ? (items.at(-1)?.createdAt ?? null) : null;
    return c.json<ListInboxResponse>({ items, next });
  })

  .post('/inbox/items/:id/open', async (c) => {
    const id = parse(shareId, c.req.param('id'));
    const session = await requireSession(c);
    const grantToken = encode(crypto.getRandomValues(new Uint8Array(32)));
    const grant = await hashToken(grantToken);
    const { sql } = services(c.get('config'));
    await call(() => sql`select api.open_inbox_item(${session}, ${id}, ${grant})`);
    return c.json<z.infer<typeof openInboxItemResponse>>({ grantToken });
  })

  .delete('/inbox/items/:id', async (c) => {
    const id = parse(shareId, c.req.param('id'));
    const session = await requireSession(c);
    const { sql } = services(c.get('config'));
    await call(() => sql`select api.remove_inbox_item(${session}, ${id})`);
    return c.body(null, 204);
  })

  .get('/shares/:id/receipts', async (c) => {
    const id = parse(shareId, c.req.param('id'));
    const session = await requireSession(c);
    const { sql } = services(c.get('config'));
    const rows = await call(
      () =>
        sql<
          {
            payload: Uint8Array;
            signature: Uint8Array;
            recorded_at: Date;
            seq: string;
            before: Uint8Array;
            checkpoint_seq: string | null;
            checkpoint_head: Uint8Array | null;
            later: Uint8Array | null;
          }[]
        >`select * from api.list_receipts(${session}, ${id})`,
    );
    const receipts = rows.map((row) => ({
      payload: encode(row.payload),
      signature: encode(row.signature),
      recordedAt: row.recorded_at.toISOString(),
      seq: Number(row.seq),
      before: encode(row.before),
      later: encodeHashes(row.later),
      checkpoint: row.checkpoint_head && {
        seq: Number(row.checkpoint_seq),
        head: encode(row.checkpoint_head),
      },
    }));
    return c.json<ListReceiptsResponse>({ receipts });
  })

  .get('/payees', async (c) => {
    const session = await requireSession(c);
    const { sql } = services(c.get('config'));
    const rows = await call(
      () => sql<{ id: string; sealed: Uint8Array }[]>`select * from api.list_payees(${session})`,
    );
    return c.json<z.infer<typeof listPayeesResponse>>({
      payees: rows.map((row) => ({ id: row.id, sealed: encode(row.sealed) })),
    });
  })

  .post('/payees', async (c) => {
    const { id, sealed } = await readJson(c.req.raw, addPayeeRequest);
    const session = await requireSession(c);
    const { sql } = services(c.get('config'));
    await call(() => sql`select api.add_payee(${session}, ${id}, ${decode(sealed)})`);
    return c.body(null, 201);
  })

  .delete('/payees/:id', async (c) => {
    const id = parse(shareId, c.req.param('id'));
    const session = await requireSession(c);
    const { sql } = services(c.get('config'));
    await call(() => sql`select api.remove_payee(${session}, ${id})`);
    return c.body(null, 204);
  });
