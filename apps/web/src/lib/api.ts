import {
  accountResponse,
  authenticatorSetup,
  backupCodesResponse,
  listSentNotesResponse,
  overviewResponse,
  type ReviewAction,
  reviewResponse,
  AppError,
  type CodePage,
  confirmedResponse,
  type CreateAccountRequest,
  type CreateInboxItemRequest,
  createShareResponse,
  type CreateShareRequest,
  errorBody,
  inboxResponse,
  listCheckpointsResponse,
  listInboxResponse,
  listPayeesResponse,
  listReceiptsResponse,
  listSharesResponse,
  myInboxResponse,
  type NewPassword,
  openInboxItemResponse,
  openShareResponse,
  type OpenShareResponse,
  peekShareResponse,
  type PeekShareResponse,
  readLogResponse,
  type ReportRequest,
  type ShareStatusResponse,
  shareStatusResponse,
  signInSettingsResponse,
  vaultResponse,
  verifyCodeResponse,
  CURRENT_AGREEMENTS,
  pendingLegalResponse,
} from '@sealhand/shared';
import type { z } from 'zod';
import { API, API_CREDENTIALS, API_HEADERS } from '@/lib/platform';

const MAX_ATTEMPTS = 4;
const BASE_DELAY_MS = 500;
const MAX_WAIT_MS = 20_000;

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  json?: unknown;
  body?: Blob;
  token?: string;
  signal?: AbortSignal | undefined;
  /** Only for calls that are harmless to repeat. Opening a one-time link is not. */
  retry?: boolean;
  /** Carries part of a file, which takes minutes on a slow connection. */
  bulk?: boolean;
}

/** The password's login value, and a code when the account uses an authenticator app. */
export interface Proven {
  currentAuthSecret: string;
  secondFactor?: string;
}

const QUICK_MS = 30_000;
const SLOW_MS = 5 * 60_000;

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const stop = (): void => {
      clearTimeout(timer);
      reject(signal?.reason as Error);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', stop);
      resolve();
    }, ms);
    if (signal?.aborted) stop();
    else signal?.addEventListener('abort', stop, { once: true });
  });
}

async function toError(response: Response): Promise<AppError> {
  const seconds = Number(response.headers.get('retry-after'));
  const options = seconds > 0 ? { retryAfterSeconds: seconds } : {};
  const body = errorBody.safeParse(await response.json().catch(() => null));
  // A proxy or outage page is not our format, so treat it as a temporary outage.
  if (!body.success) return new AppError('unavailable', options);
  return new AppError(body.data.error.code, options);
}

const isTemporary = (error: AppError): boolean =>
  error.code === 'unavailable' || error.code === 'rate_limited';

async function send(path: string, options: RequestOptions): Promise<Response> {
  const headers = new Headers(API_HEADERS);
  if (options.token) headers.set('authorization', `Bearer ${options.token}`);
  if (options.json !== undefined) headers.set('content-type', 'application/json');
  const body = options.json === undefined ? options.body : JSON.stringify(options.json);
  // Giving up early only helps when the call can be repeated.
  const patience = options.retry && !options.bulk ? QUICK_MS : SLOW_MS;
  for (let attempt = 1; ; attempt++) {
    let error: AppError;
    try {
      const response = await fetch(API + path, {
        credentials: API_CREDENTIALS,
        method: options.method ?? 'GET',
        headers,
        body: body ?? null,
        signal: AbortSignal.any([
          AbortSignal.timeout(patience),
          ...(options.signal ? [options.signal] : []),
        ]),
        redirect: 'error',
      });
      if (response.ok) return response;
      error = await toError(response);
    } catch (cause) {
      if (options.signal?.aborted) throw cause;
      error = new AppError('unavailable', { cause });
    }
    const wait = error.retryAfterSeconds
      ? error.retryAfterSeconds * 1000
      : BASE_DELAY_MS * 2 ** (attempt - 1) * (0.5 + Math.random());
    if (!options.retry || !isTemporary(error) || attempt === MAX_ATTEMPTS || wait > MAX_WAIT_MS) {
      throw error;
    }
    await sleep(wait, options.signal);
  }
}

async function read<T extends z.ZodType>(
  schema: T,
  path: string,
  options: RequestOptions,
): Promise<z.output<T>> {
  const response = await send(path, options);
  const result = schema.safeParse(await response.json().catch(() => null));
  if (!result.success) throw new AppError('unavailable', { cause: result.error });
  return result.data;
}

export const api = {
  createShare: (json: CreateShareRequest, signal?: AbortSignal) =>
    read(createShareResponse, '/shares', { method: 'POST', json, signal }),

  async uploadPart(id: string, part: number, body: Blob, token: string, signal?: AbortSignal) {
    await send(`/shares/${id}/parts/${part}`, {
      method: 'PUT',
      body,
      token,
      signal,
      retry: true,
      bulk: true,
    });
  },

  async completeShare(id: string, sealedMetadata: string, token: string, signal?: AbortSignal) {
    const json = { sealedMetadata };
    await send(`/shares/${id}/complete`, { method: 'POST', json, token, signal, retry: true });
  },

  peekShare: (id: string, linkToken: string, signal?: AbortSignal): Promise<PeekShareResponse> =>
    read(peekShareResponse, `/shares/${id}/peek`, {
      method: 'POST',
      json: { linkToken },
      signal,
      retry: true,
    }),

  openShare: (
    id: string,
    { linkToken, accessToken }: { linkToken: string; accessToken: string },
  ): Promise<OpenShareResponse> =>
    read(openShareResponse, `/shares/${id}/open`, {
      method: 'POST',
      json: { linkToken, accessToken },
    }),

  /** Reads a whole part before returning it, so a dropped connection retries just that part. */
  async downloadPart(id: string, part: number, token: string, signal?: AbortSignal): Promise<Blob> {
    for (let attempt = 1; ; attempt++) {
      const response = await send(`/shares/${id}/parts/${part}`, {
        token,
        signal,
        retry: true,
        bulk: true,
      });
      try {
        return await response.blob();
      } catch (cause) {
        if (signal?.aborted || attempt === MAX_ATTEMPTS) {
          throw new AppError('unavailable', { cause });
        }
        await sleep(BASE_DELAY_MS * 2 ** attempt, signal);
      }
    }
  },

  /** Not repeated here: whoever asks will ask again soon anyway. */
  shareStatus: (id: string, token: string, signal?: AbortSignal): Promise<ShareStatusResponse> =>
    read(shareStatusResponse, `/shares/${id}/status`, { token, signal }),

  async revokeShare(id: string, token: string) {
    await send(`/shares/${id}`, { method: 'DELETE', token, retry: true });
  },

  async reportFile(id: string, json: ReportRequest) {
    await send(`/shares/${id}/report`, { method: 'POST', json, retry: true });
  },

  async sendCode(email: string, page?: CodePage) {
    await send('/account/code', { method: 'POST', json: { email, ...(page && { page }) } });
  },
  /** Refused when nothing was confirmed here, or too long ago. */
  confirmed: (signal?: AbortSignal) =>
    read(confirmedResponse, '/account/code', { signal, retry: true }),
  verifyCode: (email: string, code: string) =>
    read(verifyCodeResponse, '/account/code/verify', { method: 'POST', json: { email, code } }),

  async createAccount(json: CreateAccountRequest) {
    await send('/account', { method: 'POST', json });
  },
  signInSettings: (email: string) =>
    read(signInSettingsResponse, '/account/sign-in/settings', {
      method: 'POST',
      json: { email },
      retry: true,
    }),
  signIn: (email: string, proof: Proven) =>
    read(vaultResponse, '/account/sign-in', {
      method: 'POST',
      json: {
        email,
        authSecret: proof.currentAuthSecret,
        ...(proof.secondFactor && { secondFactor: proof.secondFactor }),
      },
    }),
  async signOut() {
    await send('/account/sign-out', { method: 'POST', retry: true });
  },

  recover: (recoveryToken: string) =>
    read(vaultResponse, '/account/recover', { method: 'POST', json: { recoveryToken } }),
  async resetPassword(recoveryToken: string, password: NewPassword, secondFactor?: string) {
    const json = { recoveryToken, password, ...(secondFactor && { secondFactor }) };
    await send('/account/reset-password', { method: 'POST', json });
  },

  getAccount: (signal?: AbortSignal) => read(accountResponse, '/account', { signal, retry: true }),
  pendingLegal: (signal?: AbortSignal) =>
    read(pendingLegalResponse, '/account/legal', { signal, retry: true }),
  async acceptLegal() {
    const json = { accepted: CURRENT_AGREEMENTS };
    await send('/account/legal', { method: 'POST', json, retry: true });
  },
  async changePassword(proof: Proven, password: NewPassword) {
    await send('/account/password', { method: 'POST', json: { ...proof, password } });
  },
  async changeRecoveryKey(
    proof: Proven,
    next: { sealedByRecovery: string; recoveryToken: string },
  ) {
    await send('/account/recovery-key', { method: 'POST', json: { ...proof, ...next } });
  },
  async changeEmail(proof: Proven, email: string, code: string) {
    await send('/account/email', { method: 'POST', json: { ...proof, email, code } });
  },
  async deleteAccount(proof: Proven) {
    await send('/account/delete', { method: 'POST', json: proof });
  },
  async saveProfile(sealedProfile: string) {
    await send('/account/profile', { method: 'PUT', json: { sealedProfile }, retry: true });
  },
  getOverview: (signal?: AbortSignal) =>
    read(overviewResponse, '/account/overview', { signal, retry: true }),
  /** Tells the server that someone is really there. Asking for news on a timer does not count. */
  async stayActive() {
    await send('/account/active', { method: 'POST' });
  },

  setUpAuthenticator: (proof: Proven) =>
    read(authenticatorSetup, '/account/authenticator', { method: 'POST', json: proof }),
  confirmAuthenticator: (currentAuthSecret: string, code: string) =>
    read(backupCodesResponse, '/account/authenticator/confirm', {
      method: 'POST',
      json: { currentAuthSecret, code },
    }),
  newBackupCodes: (proof: Proven) =>
    read(backupCodesResponse, '/account/authenticator/backup-codes', {
      method: 'POST',
      json: proof,
    }),
  async removeAuthenticator(proof: Proven) {
    await send('/account/authenticator/remove', { method: 'POST', json: proof });
  },

  listShares(before: string | null, signal?: AbortSignal) {
    const query = before ? `?${new URLSearchParams({ before }).toString()}` : '';
    return read(listSharesResponse, `/account/shares${query}`, { signal, retry: true });
  },
  async stopShare(id: string) {
    await send(`/account/shares/${id}`, { method: 'DELETE', retry: true });
  },

  /** Safe to repeat: one opening is only ever recorded once. */
  async addReceipt(id: string, json: { payload: string; signature: string }, token: string) {
    await send(`/shares/${id}/receipt`, { method: 'POST', json, token, retry: true });
  },
  listReceipts: (id: string) =>
    read(listReceiptsResponse, `/account/shares/${id}/receipts`, { retry: true }),
  listCheckpoints: (before: number | null, signal?: AbortSignal) =>
    read(listCheckpointsResponse, `/receipts/checkpoints${before ? `?before=${before}` : ''}`, {
      signal,
      retry: true,
    }),
  readLog: (after: number, signal?: AbortSignal) =>
    read(readLogResponse, `/receipts/log?after=${after}`, { signal, retry: true }),

  findInbox: (id: string, signal?: AbortSignal) =>
    read(inboxResponse, `/inboxes/${id}`, { signal, retry: true }),
  createInboxItem: (inbox: string, json: CreateInboxItemRequest, signal?: AbortSignal) =>
    read(createShareResponse, `/inboxes/${inbox}/items`, { method: 'POST', json, signal }),
  getInbox: (signal?: AbortSignal) =>
    read(myInboxResponse, '/account/inbox', { signal, retry: true }),
  async setInbox(id: string) {
    await send('/account/inbox', { method: 'PUT', json: { id }, retry: true });
  },
  async removeInbox() {
    await send('/account/inbox', { method: 'DELETE', retry: true });
  },
  listInbox(before: string | null, signal?: AbortSignal) {
    const query = before ? `?${new URLSearchParams({ before }).toString()}` : '';
    return read(listInboxResponse, `/account/inbox/items${query}`, { signal, retry: true });
  },
  openInboxItem: (id: string) =>
    read(openInboxItemResponse, `/account/inbox/items/${id}/open`, { method: 'POST', retry: true }),
  async removeInboxItem(id: string) {
    await send(`/account/inbox/items/${id}`, { method: 'DELETE', retry: true });
  },
  /** Removes an entry whose file is already gone from the history. */
  async forgetInboxItem(id: string) {
    await send(`/account/inbox/history/${id}`, { method: 'DELETE', retry: true });
  },

  listSentNotes(before: string | null, signal?: AbortSignal) {
    const query = before ? `?${new URLSearchParams({ before }).toString()}` : '';
    return read(listSentNotesResponse, `/account/sent-notes${query}`, { signal, retry: true });
  },
  async addSentNote(id: string, sealed: string) {
    await send('/account/sent-notes', { method: 'POST', json: { id, sealed } });
  },
  async removeSentNote(id: string) {
    await send(`/account/sent-notes/${id}`, { method: 'DELETE', retry: true });
  },

  async startReview(token: string) {
    await send('/review/start', { method: 'POST', json: { token } });
  },
  async renewReview(token: string) {
    await send('/review/renew', { method: 'POST', json: { token } });
  },
  getReview: (signal?: AbortSignal) => read(reviewResponse, '/review', { signal, retry: true }),
  async reviewPart(part: number): Promise<Blob> {
    return (await send(`/review/parts/${part}`, { retry: true, bulk: true })).blob();
  },
  async finishReading() {
    await send('/review/opened', { method: 'POST', retry: true });
  },
  async decideReview(action: ReviewAction) {
    await send('/review/decide', { method: 'POST', json: { action } });
  },

  listPayees: (signal?: AbortSignal) =>
    read(listPayeesResponse, '/account/payees', { signal, retry: true }),
  async addPayee(id: string, sealed: string) {
    await send('/account/payees', { method: 'POST', json: { id, sealed } });
  },
  async removePayee(id: string) {
    await send(`/account/payees/${id}`, { method: 'DELETE', retry: true });
  },
};
