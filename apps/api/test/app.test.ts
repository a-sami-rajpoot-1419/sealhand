import { errorBody } from '@sealhand/shared';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { parseEnv } from '../src/env.ts';

const env = { APP_ENV: 'development', APP_ORIGIN: 'http://localhost:5173' };

describe('api', () => {
  it('reports health', async () => {
    const res = await createApp().request('/api/health', {}, env);
    expect(res.status).toBe(200);
    expect(res.headers.get('x-request-id')).toBeTruthy();
  });

  it('answers unknown routes in the shared error format', async () => {
    const res = await createApp().request('/api/nope', {}, env);
    expect(res.status).toBe(404);
    expect(errorBody.parse(await res.json()).error.code).toBe('not_found');
  });

  it('never returns internal error detail', async () => {
    const app = createApp();
    app.get('/api/boom', () => {
      throw new Error('db password is hunter2');
    });
    const res = await app.request('/api/boom', {}, env);
    expect(res.status).toBe(500);
    expect(await res.text()).not.toContain('hunter2');
  });
});

describe('configuration', () => {
  it('names a missing setting', () => {
    expect(() => parseEnv({ APP_ENV: 'production' })).toThrow(/APP_ORIGIN/);
  });

  it('requires https outside development', () => {
    expect(() => parseEnv({ APP_ENV: 'production', APP_ORIGIN: 'http://sealhand.test' })).toThrow(
      /https/,
    );
  });

  it('does not echo a bad value', () => {
    expect(() => parseEnv({ APP_ENV: 's3cret', APP_ORIGIN: env.APP_ORIGIN })).toThrow(
      /^(?!.*s3cret)/,
    );
  });
});
