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

describe('writes from outside the site', () => {
  const chromium = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop';
  const firefox = 'moz-extension://3f0c1d6e-5b7a-4c7e-9d59-0a1b2c3d4e5f';
  const share = '/api/shares/AAAAAAAAAAAAAAAAAAAAAA';

  async function refusal(
    method: string,
    path: string,
    headers: Record<string, string>,
  ): Promise<string> {
    const res = await createApp().request(path, { method, headers }, env);
    return errorBody.parse(await res.json()).error.code;
  }

  // An empty request that gets past the guard is refused as invalid or without its token.
  it.each([
    ['POST', '/api/shares', 'bad_request'],
    ['PUT', `${share}/parts/0`, 'unauthenticated'],
    ['POST', `${share}/complete`, 'unauthenticated'],
    ['POST', `${share}/peek`, 'bad_request'],
    ['POST', `${share}/open`, 'bad_request'],
    ['POST', `${share}/receipt`, 'unauthenticated'],
    ['POST', `${share}/report`, 'bad_request'],
    ['DELETE', share, 'unauthenticated'],
  ])('lets the extension reach %s %s', async (method, path, code) => {
    for (const origin of [chromium, firefox]) {
      expect(await refusal(method, path, { origin, 'sealhand-extension': '1' })).toBe(code);
      expect(await refusal(method, path, { origin })).toBe('forbidden');
    }
  });

  it.each([
    '/api/account',
    '/api/account/sign-in',
    '/api/account/sign-out',
    '/api/inboxes/AAAAAAAAAAAAAAAAAAAAAA/items',
    '/api/review/start',
    '/api/receipts',
    '/api/sharesX',
    '/api/shares/../account/sign-out',
    '/api/shares/%2e%2e/account/sign-out',
    '/api/shares%2f..%2faccount/sign-out',
  ])('keeps %s closed to it', async (path) => {
    const headers = { origin: chromium, 'sealhand-extension': '1' };
    expect(await refusal('POST', path, headers)).toBe('forbidden');
  });

  it('refuses a request that brings a cookie, so nobody can act for a signed-in person', async () => {
    const headers = { origin: chromium, 'sealhand-extension': '1' };
    for (const cookie of ['session=abc', '__Host-session=abc', 'other=1']) {
      expect(await refusal('POST', '/api/shares', { ...headers, cookie })).toBe('forbidden');
    }
  });

  it.each(['0', '2', '01', '1, 1', 'x'])('tells version %j to update', async (version) => {
    const headers = { origin: chromium, 'sealhand-extension': version };
    expect(await refusal('POST', '/api/shares', headers)).toBe('outdated');
  });

  // A browser asks this before a website may send the header. Without a yes, it never does.
  it('never allows another website to send the header', async () => {
    const headers = {
      origin: 'https://evil.test',
      'access-control-request-method': 'POST',
      'access-control-request-headers': 'sealhand-extension,content-type',
    };
    const res = await createApp().request('/api/shares', { method: 'OPTIONS', headers }, env);
    expect(res.status).toBe(403);
    const allowed = [...res.headers.keys()].filter((name) => name.startsWith('access-control'));
    expect(allowed).toEqual([]);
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
