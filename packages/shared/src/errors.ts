import { z } from './zod-config.ts';

/**
 * Every failure the API can report. The status and message are safe to show to anyone:
 * they never reveal whether an account, link or file exists beyond what the caller proved.
 */
export const ERRORS = {
  bad_request: { status: 400, message: 'Something in that request was not valid.' },
  outdated: {
    status: 400,
    message: 'This version of the extension is too old. Update it in your browser, then try again.',
  },
  unauthenticated: { status: 401, message: 'Please sign in to continue.' },
  invalid_credentials: { status: 401, message: 'That email or password is not right.' },
  invalid_code: { status: 401, message: 'That code is wrong or has expired.' },
  second_factor_needed: {
    status: 401,
    message: 'Enter the code from your authenticator app, or one of your backup codes.',
  },
  invalid_second_factor: {
    status: 401,
    message: 'That code is wrong or was already used. Wait for the next one, then try again.',
  },
  wrong_recovery_key: { status: 401, message: 'That recovery key does not match this account.' },
  wrong_password: { status: 401, message: 'That password is not right.' },
  forbidden: { status: 403, message: 'You do not have access to that.' },
  blocked: {
    status: 403,
    message:
      'Sending is paused for you, because we checked a file you sent after a report and removed it. If this is a mistake, tell us: the "Reports and takedowns" page says how.',
  },
  not_found: { status: 404, message: 'We could not find that. It may have expired.' },
  conflict: { status: 409, message: 'That changed while you were working. Please try again.' },
  address_in_use: { status: 409, message: 'That address already has an account.' },
  gone: { status: 410, message: 'This link has ended: it expired, was used up or was stopped.' },
  too_large: { status: 413, message: 'That file is larger than the limit.' },
  locked: { status: 423, message: 'Too many wrong passwords. This link is locked for now.' },
  quota_exceeded: {
    status: 429,
    message: 'You have reached your storage limit. Delete a file or wait for one to expire.',
  },
  inbox_full: {
    status: 429,
    message: 'That inbox is full right now. Ask its owner to make room, then try again.',
  },
  rate_limited: { status: 429, message: 'Too many attempts. Please wait and try again.' },
  internal: { status: 500, message: 'Something went wrong on our side. Please try again.' },
  unavailable: { status: 503, message: 'We are having trouble right now. Please try again soon.' },
  at_capacity: { status: 503, message: 'Our storage is full right now. Please try again later.' },
} as const;

export type ErrorCode = keyof typeof ERRORS;

export const errorCodes = Object.keys(ERRORS) as [ErrorCode, ...ErrorCode[]];

export const errorBody = z.object({
  error: z.object({
    code: z.enum(errorCodes),
    message: z.string(),
    requestId: z.string(),
  }),
});

export type ErrorBody = z.infer<typeof errorBody>;

export class AppError extends Error {
  override readonly name = 'AppError';
  readonly code: ErrorCode;
  readonly retryAfterSeconds: number | undefined;

  constructor(code: ErrorCode, options: { cause?: unknown; retryAfterSeconds?: number } = {}) {
    super(ERRORS[code].message, options.cause === undefined ? {} : { cause: options.cause });
    this.code = code;
    this.retryAfterSeconds = options.retryAfterSeconds;
  }
}
