import { loadPayees } from '@/features/payment/payees';
import { loadSentNotes } from '@/features/inbox/sent-notes';
import { runCrypto } from '@/lib/crypto-client';
import { api } from '@/lib/api';
import type { OpenAccount } from './account-actions';
import { openLabel } from './label';
import { openProfile } from './profile';

/** Reads every page of a list. */
async function all<T>(
  page: (before: string | null) => Promise<{ list: T[]; next: string | null }>,
): Promise<T[]> {
  const found: T[] = [];
  let before: string | null = null;
  do {
    const { list, next } = await page(before);
    found.push(...list);
    before = next;
  } while (before);
  return found;
}

async function collect(account: OpenAccount) {
  const [details, shares, received, notes, { payees }, inbox] = await Promise.all([
    api.getAccount(),
    all(async (before) => {
      const { shares: list, next } = await api.listShares(before);
      return { list, next };
    }),
    all(async (before) => {
      const { items, next } = await api.listInbox(before);
      const opened = items.length
        ? await runCrypto('openInbox', {
            items: items.map(({ id, sealedIdentity, sealedMetadata }) => ({
              id,
              sealedIdentity,
              sealedMetadata,
            })),
            identity: account.vault.keys.identity,
          })
        : [];
      return { list: items.map((item, i) => ({ item, opened: opened[i] ?? null })), next };
    }),
    all((before) => loadSentNotes(account, before)),
    loadPayees(account),
    api.getInbox(),
  ]);
  return {
    exportedAt: new Date().toISOString(),
    email: details.email,
    profile: details.sealedProfile ? await openProfile(account, details.sealedProfile) : null,
    authenticatorApp: details.authenticator,
    publicEncryptionKey: account.vault.keys.recipient,
    inboxLinkId: inbox.id,
    sentFiles: await Promise.all(
      shares.map(async ({ sealedLabel, ...share }) => {
        const label = await openLabel(account, { id: share.id, sealedLabel });
        return { name: label ? label.name : null, ...share };
      }),
    ),
    sentToInboxes: notes.map(({ id, name, size, inbox: to, from, message, createdAt }) => ({
      id,
      name,
      size,
      inbox: to,
      from,
      message,
      createdAt,
    })),
    received: received.map(({ item, opened }) => ({
      id: item.id,
      name: opened ? opened.metadata.name : null,
      from: opened ? opened.note.from : null,
      message: opened ? opened.note.message : null,
      size: item.size,
      state: item.state,
      openedAt: item.openedAt,
      createdAt: item.createdAt,
      expiresAt: item.expiresAt,
    })),
    confirmedPayees: payees,
  };
}

type Data = Awaited<ReturnType<typeof collect>>;

/**
 * One cell. A spreadsheet runs text that starts with one of these signs as a formula, and names and
 * notes in here come from strangers, so such text gets an apostrophe in front.
 */
export function cell(value: string | number | null): string {
  const text = String(value ?? '');
  const safe = typeof value === 'string' && /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/** Sent and received files as one table. */
export function toTable(data: Pick<Data, 'sentFiles' | 'sentToInboxes' | 'received'>): string {
  const rows: (string | number | null)[][] = [
    ['Direction', 'Name', 'Date', 'Bytes', 'State', 'Times opened', 'Name given', 'Message'],
    ...data.sentFiles.map((file) => [
      'Sent by link',
      file.name,
      file.createdAt,
      file.size,
      file.state,
      file.opens,
      '',
      '',
    ]),
    ...data.sentToInboxes.map((file) => [
      'Sent to an inbox',
      file.name,
      file.createdAt,
      file.size,
      '',
      '',
      file.from,
      file.message,
    ]),
    ...data.received.map((file) => [
      'Received',
      file.name,
      file.createdAt,
      file.size,
      file.openedAt ? `${file.state}, opened ${file.openedAt}` : file.state,
      '',
      file.from,
      file.message,
    ]),
  ];
  // The mark at the start makes spreadsheet programs read other alphabets correctly.
  return `\uFEFF${rows.map((row) => row.map(cell).join(',')).join('\r\n')}\r\n`;
}

/** Everything we store about an account, opened here. */
export async function exportData(account: OpenAccount, as: 'table' | 'everything'): Promise<Blob> {
  const data = await collect(account);
  return as === 'table'
    ? new Blob([toTable(data)], { type: 'text/csv' })
    : new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
}
