/** What the operator can do with the link from a report email. Everything is about that one file. */
import {
  AppError,
  decideReviewRequest,
  partNumber,
  type ReviewResponse,
  reviewTokenRequest,
} from '@sealhand/shared';
import { type Context, Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { AppEnv } from '../app.ts';
import { encode } from '../base64.ts';
import { call } from '../db.ts';
import { limit, parse, readJson, senderHash } from '../guard.ts';
import { hashToken } from '../hash.ts';
import { log } from '../log.ts';
import { sendReviewLink } from '../reviews.ts';
import { services } from '../services.ts';
import { cookie } from '../session.ts';
import { partKey } from '../storage.ts';

/** As long as the database allows a review to take. */
const REVIEW_SECONDS = 60 * 60;

async function requireReview(c: Context<AppEnv>): Promise<Uint8Array> {
  const token = getCookie(c, cookie(c, 'review').name);
  if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) throw new AppError('unauthenticated');
  return hashToken(token);
}

export const review = new Hono<AppEnv>()
  .post('/start', async (c) => {
    const config = c.get('config');
    const { token } = await readJson(c.req.raw, reviewTokenRequest);
    const { sql } = services(config);
    await limit(sql, await senderHash(c.req.raw, config.HASH_KEY), 'review.start');
    const session = encode(crypto.getRandomValues(new Uint8Array(32)));
    const [link, hash] = await Promise.all([hashToken(token), hashToken(session)]);
    await call(() => sql`select api.start_review(${link}, ${hash})`);
    const { name, options } = cookie(c, 'review');
    setCookie(c, name, session, { ...options, maxAge: REVIEW_SECONDS });
    log('info', 'review_started');
    return c.body(null, 204);
  })

  /** Always answers the same, and emails only the operator, so asking for others gains nothing. */
  .post('/renew', async (c) => {
    const config = c.get('config');
    const { token } = await readJson(c.req.raw, reviewTokenRequest);
    const { sql } = services(config);
    await limit(sql, await senderHash(c.req.raw, config.HASH_KEY), 'review.renew');
    const link = await hashToken(token);
    const [row] = await call(
      () => sql<{ share: string | null }[]>`select api.renew_review(${link}) as share`,
    );
    if (row?.share) await sendReviewLink(config, sql, row.share, null);
    return c.body(null, 204);
  })

  .get('/', async (c) => {
    const session = await requireReview(c);
    const { sql } = services(c.get('config'));
    const [file] = await call(
      () =>
        sql<
          {
            share_id: string;
            state: ReviewResponse['state'];
            size_bytes: string | null;
            part_count: number | null;
            opens: number | null;
            sent_at: Date | null;
            sealed_metadata: Uint8Array | null;
            can_open: boolean;
            checked: boolean;
            earlier_blocks: number;
            session_until: Date;
          }[]
        >`select * from api.get_review(${session})`,
    );
    if (!file) throw new AppError('unauthenticated');
    const reports = await call(
      () =>
        sql<
          {
            reason: ReviewResponse['reports'][number]['reason'];
            details: string | null;
            contact: string | null;
            created_at: Date;
            sealed_key: Uint8Array | null;
          }[]
        >`select * from api.get_review_reports(${session})`,
    );
    return c.json<ReviewResponse>({
      shareId: file.share_id,
      state: file.state,
      size: file.size_bytes === null ? null : Number(file.size_bytes),
      partCount: file.part_count,
      opens: file.opens,
      sentAt: file.sent_at?.toISOString() ?? null,
      sealedMetadata: file.sealed_metadata && encode(file.sealed_metadata),
      canOpen: file.can_open,
      checked: file.checked,
      earlierBlocks: file.earlier_blocks,
      endsAt: file.session_until.toISOString(),
      reports: reports.map((row) => ({
        reason: row.reason,
        details: row.details,
        contact: row.contact,
        createdAt: row.created_at.toISOString(),
        sealedKey: row.sealed_key && encode(row.sealed_key),
      })),
    });
  })

  .get('/parts/:part', async (c) => {
    const session = await requireReview(c);
    const part = parse(partNumber, c.req.param('part'));
    const { sql, blobs } = services(c.get('config'));
    const [row] = await call(
      () => sql<{ share_id: string; size_bytes: number }[]>`
        select * from api.review_part(${session}, ${part})`,
    );
    if (!row) throw new AppError('not_found');
    return new Response(await blobs.get(partKey(row.share_id, part)), {
      headers: {
        'content-type': 'application/octet-stream',
        'content-length': String(row.size_bytes),
      },
    });
  })

  .post('/opened', async (c) => {
    const session = await requireReview(c);
    const { sql } = services(c.get('config'));
    await call(() => sql`select api.finish_reading(${session})`);
    return c.body(null, 204);
  })

  .post('/decide', async (c) => {
    const session = await requireReview(c);
    const { action } = await readJson(c.req.raw, decideReviewRequest);
    const { sql } = services(c.get('config'));
    await call(() => sql`select api.decide_review(${session}, ${action})`);
    const { name, options } = cookie(c, 'review');
    deleteCookie(c, name, options);
    log('warn', 'review_decided', { action });
    return c.body(null, 204);
  });
