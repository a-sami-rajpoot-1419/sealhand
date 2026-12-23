import { describe, expect, it } from 'vitest';
import { AppError, errorBody, errorCodes, ERRORS } from './index.ts';

describe('errors', () => {
  it('gives every code an error status and a message', () => {
    for (const code of errorCodes) {
      expect(ERRORS[code].status).toBeGreaterThanOrEqual(400);
      expect(ERRORS[code].message.length).toBeGreaterThan(0);
    }
  });

  it('keeps the cause for logs but out of the message', () => {
    const cause = new Error('password=hunter2');
    const error = new AppError('internal', { cause });
    expect(error.cause).toBe(cause);
    expect(error.message).not.toContain('hunter2');
  });

  it('rejects an unknown code', () => {
    const body = { error: { code: 'nope', message: 'x', requestId: '1' } };
    expect(errorBody.safeParse(body).success).toBe(false);
  });
});
