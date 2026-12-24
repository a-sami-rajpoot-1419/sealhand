import { AppError, ERRORS, type ErrorBody, type ErrorCode } from '@sealhand/shared';
import { type Context, Hono } from 'hono';
import { type Config, parseEnv } from './env.ts';
import { sameOrigin } from './guard.ts';
import { describeError, log } from './log.ts';
import { accountItems } from './routes/account-items.ts';
import { accounts } from './routes/accounts.ts';
import { inboxes } from './routes/inboxes.ts';
import { receipts } from './routes/receipts.ts';
import { review } from './routes/review.ts';
import { shares } from './routes/shares.ts';

export type AppEnv = {
  Bindings: Record<string, unknown>;
  Variables: { config: Config; requestId: string };
};

function errorResponse(c: Context<AppEnv>, code: ErrorCode, retryAfter?: number): Response {
  const { status, message } = ERRORS[code];
  if (retryAfter !== undefined) c.header('Retry-After', String(retryAfter));
  c.header('Cache-Control', 'no-store');
  return c.json<ErrorBody>({ error: { code, message, requestId: c.get('requestId') } }, status);
}

export function createApp(): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.use('*', async (c, next) => {
    c.set('requestId', crypto.randomUUID());
    c.set('config', parseEnv(c.env));
    await next();
    c.header('X-Request-Id', c.get('requestId'));
    c.header('Cache-Control', 'no-store');
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
    c.header('Cross-Origin-Resource-Policy', 'same-origin');
    c.header('Referrer-Policy', 'no-referrer');
  });

  app.use('/api/*', sameOrigin);
  app.get('/api/health', (c) => c.json({ status: 'ok' }));

  app.route('/api/account', accounts);
  app.route('/api/account', accountItems);
  app.route('/api/inboxes', inboxes);
  app.route('/api/receipts', receipts);
  app.route('/api/review', review);
  app.route('/api/shares', shares);

  app.notFound((c) => errorResponse(c, 'not_found'));

  app.onError((error, c) => {
    if (error instanceof AppError) {
      if (ERRORS[error.code].status >= 500) {
        log('error', 'request_failed', {
          requestId: c.get('requestId'),
          code: error.code,
          error: describeError(error),
        });
      }
      return errorResponse(c, error.code, error.retryAfterSeconds);
    }
    log('error', 'unhandled_error', {
      requestId: c.get('requestId'),
      error: describeError(error),
    });
    return errorResponse(c, 'internal');
  });

  return app;
}
