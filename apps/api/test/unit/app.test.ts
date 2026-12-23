import { AppError, errorBody } from '@sealhand/shared';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.ts';
import { parseEnv } from '../../src/env.ts';
import { networkOf } from '../../src/guard.ts';
import { describeError } from '../../src/log.ts';

const env = {
  APP_ENV: 'development',
  APP_ORIGIN: 'http://localhost:5173',
  DB: { connectionString: 'postgres://unused' },
  SUPABASE_URL: 'http://127.0.0.1:24321',
  SUPABASE_SECRET_KEY: 'unused-key-for-unit-tests',
  HASH_KEY: 'unused-hash-key-for-unit-tests-00000',
};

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
  it.each(Object.keys(env))('names %s when it is missing', (name) => {
    expect(() => parseEnv({ ...env, [name]: undefined })).toThrow(name);
  });

  it('requires https outside development', () => {
    const production = { ...env, APP_ENV: 'production' };
    expect(() => parseEnv(production)).toThrow(/APP_ORIGIN: must use https.*SUPABASE_URL/);
  });

  it('refuses development settings on a live site', () => {
    const live = { ...env, APP_ORIGIN: 'https://sealhand.example' };
    expect(() => parseEnv(live)).toThrow('APP_ENV: is development on a live site');
  });

  it('does not echo a bad value', () => {
    expect(() => parseEnv({ ...env, HASH_KEY: 's3cret' })).toThrow(/^(?!.*s3cret)/);
  });
});

describe('logged errors', () => {
  it('keep database codes but not messages, which can quote user values', () => {
    const cause = Object.assign(new Error('bad value "ana@example.test"'), {
      name: 'PostgresError',
      code: '22P02',
    });
    const text = describeError(new AppError('internal', { cause }));
    expect(text).toContain('PostgresError 22P02');
    expect(text).not.toContain('ana@');
  });
});

describe('networkOf', () => {
  it.each([
    ['203.0.113.7', '203.0.113.7'],
    ['2001:db8:1:2:3:4:5:6', '2001:db8:1:2'],
    ['2001:0DB8:0001:0002::9', '2001:db8:1:2'],
    ['2001:db8::1', '2001:db8:0:0'],
    ['::1', '0:0:0:0'],
  ])('groups %s as %s', (address, network) => {
    expect(networkOf(address)).toBe(network);
  });
});
