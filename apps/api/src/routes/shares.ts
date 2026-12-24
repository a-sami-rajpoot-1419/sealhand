import {
  addReceiptRequest,
  AppError,
  completeShareRequest,
  createShareRequest,
  type createShareResponse,
  openShareRequest,
  type OpenShareResponse,
  partCount,
  partNumber,
  peekShareRequest,
  type PeekShareResponse,
  receiptClaims,
  reportRequest,
  shareId,
  type ShareState,
  type ShareStatusResponse,
  token,
} from '@sealhand/shared';
import { Hono } from 'hono';
import type { z } from 'zod';
import type { AppEnv } from '../app.ts';
import { decode, encode } from '../base64.ts';
import { call } from '../db.ts';
import { bearer, limit, parse, readJson, senderHash } from '../guard.ts';
import { hashToken, signatureMatches } from '../hash.ts';
import { describeError, log } from '../log.ts';
import { sendReviewLink } from '../reviews.ts';
import { services } from '../services.ts';
import { optionalSession, requireSession } from '../session.ts';
import { partKey } from '../storage.ts';

interface PeekRow {
  status: 'ready' | 'gone';
  password_salt: Uint8Array | null;
  size_bytes: string;
  expires_at: Date;
  opens_left: number | null;
  retry_after: number | null;
  receipt: boolean;
}

interface OpenRow {
  status: 'ok' | 'not_found' | 'gone' | 'locked' | 'wrong_password';
  retry_after: number;
  sealed_identity: Uint8Array;
  sealed_metadata: Uint8Array;
  size_bytes: string;
  part_count: number;
}

interface StatusRow {
  state: ShareState;
  opens: number;
  max_opens: number | null;
  expires_at: Date;
}

/** The bytes a receipt's signature covers, as `sign` in packages/crypto builds them. */
function receiptMessage(payload: Uint8Array): Uint8Array {
  const purpose = new TextEncoder().encode('sealhand/v1/sign/receipt');
  const message = new Uint8Array(8 + purpose.length + payload.length);
  const view = new DataView(message.buffer);
  view.setUint32(0, purpose.length);
  message.set(purpose, 4);
  view.setUint32(4 + purpose.length, payload.length);
  message.set(payload, 8 + purpose.length);
  return message;
}

/** Whether a receipt names this file and this opening, so one cannot stand in for another. */
function isFor(payload: Uint8Array, share: string, grant: Uint8Array): boolean {
  try {
    const claims = receiptClaims.parse(JSON.parse(new TextDecoder().decode(payload)));
    return claims.share === share && claims.opening === encode(grant);
  } catch {
    return false;
  }
}

export const shares = new Hono<AppEnv>()
  .post('/', async (c) => {
    const config = c.get('config');
    const body = await readJson(c.req.raw, createShareRequest);
    const [session, sender, manage, link, access] = await Promise.all([
      optionalSession(c),
      senderHash(c.req.raw, config.HASH_KEY),
      hashToken(body.manageToken),
      hashToken(body.linkToken),
      hashToken(body.accessToken),
    ]);
    const { sql } = services(config);
    await limit(sql, sender, 'share.create');
    const [row] = await call(
      () => sql<{ expires_at: Date }[]>`
        select api.create_share(
          ${body.id}, ${session}, ${sender}, ${manage}, ${link}, ${access},
          ${body.passwordSalt === undefined ? null : decode(body.passwordSalt)},
          ${decode(body.sealedIdentity)},
          ${body.sealedLabel === undefined ? null : decode(body.sealedLabel)},
          ${body.size}, ${partCount(body.size)}, ${body.maxOpens ?? null}, ${body.ageSeconds},
          ${body.receiptKey === undefined ? null : decode(body.receiptKey)}
        ) as expires_at`,
    );
    if (!row) throw new AppError('internal');
    const reply = { expiresAt: row.expires_at.toISOString() };
    return c.json<z.infer<typeof createShareResponse>>(reply, 201);
  })

  .put('/:id/parts/:part', async (c) => {
    const id = parse(shareId, c.req.param('id'));
    const part = parse(partNumber, c.req.param('part'));
    const manage = await hashToken(bearer(c.req.header('authorization'), token));
    const body = c.req.raw.body as ReadableStream<Uint8Array> | null;
    if (!body) throw new AppError('bad_request');
    const { sql, blobs } = services(c.get('config'));
    const [row] = await call(
      () => sql<{ size: number }[]>`select api.check_part(${id}, ${manage}, ${part}) as size`,
    );
    if (!row || Number(c.req.header('content-length')) !== row.size) {
      throw new AppError('bad_request');
    }
    await blobs.put(partKey(id, part), body, row.size);
    try {
      await call(() => sql`select api.record_part(${id}, ${manage}, ${part}, ${row.size})`);
    } catch (error) {
      // The file may have been stopped and cleaned up while this part was still arriving.
      const [file] = await call(
        () => sql<{ kept: boolean }[]>`select api.keeps_parts(${id}) as kept`,
      );
      if (file?.kept === false) await blobs.delete([partKey(id, part)]);
      throw error;
    }
    return c.body(null, 204);
  })

  .post('/:id/complete', async (c) => {
    const id = parse(shareId, c.req.param('id'));
    const manage = await hashToken(bearer(c.req.header('authorization'), token));
    const { sealedMetadata } = await readJson(c.req.raw, completeShareRequest);
    const { sql } = services(c.get('config'));
    await call(() => sql`select api.complete_share(${id}, ${manage}, ${decode(sealedMetadata)})`);
    return c.body(null, 204);
  })

  .post('/:id/peek', async (c) => {
    const config = c.get('config');
    const id = parse(shareId, c.req.param('id'));
    const { linkToken } = await readJson(c.req.raw, peekShareRequest);
    const [sender, link] = await Promise.all([
      senderHash(c.req.raw, config.HASH_KEY),
      hashToken(linkToken),
    ]);
    const { sql } = services(config);
    await limit(sql, sender, 'share.peek');
    const [row] = await call(
      () => sql<PeekRow[]>`
        select p.*, api.wants_receipt(${id}, ${link}) as receipt
        from api.peek_share(${id}, ${link}) p`,
    );
    if (!row) throw new AppError('not_found');
    if (row.status === 'gone') throw new AppError('gone');
    return c.json<PeekShareResponse>({
      passwordSalt: row.password_salt && encode(row.password_salt),
      size: Number(row.size_bytes),
      expiresAt: row.expires_at.toISOString(),
      opensLeft: row.opens_left,
      lockedForSeconds: row.retry_after ?? 0,
      receipt: row.receipt,
    });
  })

  .get('/:id/status', async (c) => {
    const config = c.get('config');
    const id = parse(shareId, c.req.param('id'));
    const [sender, manage] = await Promise.all([
      senderHash(c.req.raw, config.HASH_KEY),
      hashToken(bearer(c.req.header('authorization'), token)),
    ]);
    const { sql } = services(config);
    await limit(sql, sender, 'share.status');
    const [row] = await call(
      () => sql<StatusRow[]>`select * from api.share_status(${id}, ${manage})`,
    );
    if (!row) throw new AppError('not_found');
    return c.json<ShareStatusResponse>({
      state: row.state,
      opens: row.opens,
      maxOpens: row.max_opens,
      expiresAt: row.expires_at.toISOString(),
    });
  })

  .post('/:id/open', async (c) => {
    const config = c.get('config');
    const id = parse(shareId, c.req.param('id'));
    const body = await readJson(c.req.raw, openShareRequest);
    const grantToken = encode(crypto.getRandomValues(new Uint8Array(32)));
    const [sender, link, access, grant] = await Promise.all([
      senderHash(c.req.raw, config.HASH_KEY),
      hashToken(body.linkToken),
      hashToken(body.accessToken),
      hashToken(grantToken),
    ]);
    const { sql } = services(config);
    await limit(sql, sender, 'share.open');
    const [row] = await call(
      () => sql<OpenRow[]>`select * from api.open_share(${id}, ${link}, ${access}, ${grant})`,
    );
    if (!row) throw new AppError('internal');
    if (row.status === 'locked') {
      throw new AppError('locked', { retryAfterSeconds: row.retry_after });
    }
    if (row.status !== 'ok') throw new AppError(row.status);
    return c.json<OpenShareResponse>({
      grantToken,
      sealedIdentity: encode(row.sealed_identity),
      sealedMetadata: encode(row.sealed_metadata),
      size: Number(row.size_bytes),
      partCount: row.part_count,
    });
  })

  .get('/:id/parts/:part', async (c) => {
    const id = parse(shareId, c.req.param('id'));
    const part = parse(partNumber, c.req.param('part'));
    const config = c.get('config');
    const [grant, reader] = await Promise.all([
      hashToken(bearer(c.req.header('authorization'), token)),
      senderHash(c.req.raw, config.HASH_KEY),
    ]);
    const { sql, blobs } = services(config);
    const [row] = await call(
      () => sql<{ size: number }[]>`
        select api.use_grant(${id}, ${grant}, ${part}, ${reader}) as size`,
    );
    if (!row) throw new AppError('not_found');
    return new Response(await blobs.get(partKey(id, part)), {
      headers: {
        'content-type': 'application/octet-stream',
        'content-length': String(row.size),
      },
    });
  })

  .post('/:id/receipt', async (c) => {
    const id = parse(shareId, c.req.param('id'));
    const grant = await hashToken(bearer(c.req.header('authorization'), token));
    const body = await readJson(c.req.raw, addReceiptRequest);
    const [payload, signature] = [decode(body.payload), decode(body.signature)];
    const { sql } = services(c.get('config'));
    const [row] = await call(
      () => sql<{ key: Uint8Array | null }[]>`select api.receipt_key(${id}, ${grant}) as key`,
    );
    if (!row?.key) throw new AppError('not_found');
    // Keeps junk and replays out of a log that can never be edited.
    if (
      !(await signatureMatches(row.key, signature, receiptMessage(payload))) ||
      !isFor(payload, id, grant)
    ) {
      throw new AppError('bad_request');
    }
    await call(() => sql`select api.record_receipt(${id}, ${grant}, ${payload}, ${signature})`);
    return c.body(null, 204);
  })

  .post('/:id/report', async (c) => {
    const config = c.get('config');
    const id = parse(shareId, c.req.param('id'));
    const { linkToken, reason, details, contact, sealedKey } = await readJson(
      c.req.raw,
      reportRequest,
    );
    const [reporter, link] = await Promise.all([
      senderHash(c.req.raw, config.HASH_KEY),
      linkToken === undefined ? null : hashToken(linkToken),
    ]);
    // Without the link, the file must be in the reporter's own inbox.
    const session = link ? null : await requireSession(c);
    const { sql } = services(config);
    await limit(sql, reporter, 'share.report');
    const [row] = await call(
      () => sql<{ is_new: boolean }[]>`
        select api.file_report(${id}, ${link}, ${session}, ${reporter}, ${reason},
          ${details ?? null}, ${contact ?? null},
          ${sealedKey === undefined ? null : decode(sealedKey)}) as is_new`,
    );
    if (row?.is_new) {
      // The report is already stored, so the reporter neither waits for the email nor sees it fail.
      c.executionCtx.waitUntil(
        sendReviewLink(config, sql, id, { reason, details, contact }).catch((error: unknown) => {
          log('error', 'review_link_failed', { error: describeError(error) });
        }),
      );
    }
    log('warn', 'abuse_reported', { reason, withKey: sealedKey !== undefined });
    return c.body(null, 204);
  })

  .delete('/:id', async (c) => {
    const id = parse(shareId, c.req.param('id'));
    const manage = await hashToken(bearer(c.req.header('authorization'), token));
    const { sql } = services(c.get('config'));
    await call(() => sql`select api.revoke_share(${id}, ${manage}, null)`);
    return c.body(null, 204);
  });
