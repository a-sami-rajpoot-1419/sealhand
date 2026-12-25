/** Tells the operator about a report, with a link that starts one review of that one file. */
import type { ReportRequest, ShareState } from '@sealhand/shared';
import { encode } from './base64.ts';
import { call, type Sql } from './db.ts';
import type { Config } from './env.ts';
import { hashToken } from './hash.ts';
import { log } from './log.ts';
import { type Part, sendEmail } from './mail.ts';

const REASONS: Record<ReportRequest['reason'], string> = {
  malware: 'Harmful software',
  fraud: 'Fraud or a scam',
  illegal: 'Illegal content',
  copyright: 'Copyright',
  other: 'Something else',
};

const STATES: Record<ShareState, string> = {
  uploading: 'Not finished',
  ready: 'Still works',
  consumed: 'Used up',
  expired: 'Expired',
  revoked: 'Taken back by the sender',
  guessed: 'Ended after too many wrong passwords',
  removed: 'Removed by us',
};

interface FileRow {
  size_bytes: string;
  sent_at: Date;
  opens: number;
  state: ShareState;
  can_open: boolean;
}

/**
 * Strangers write this. Without control characters it cannot fake a line of ours, and without curly
 * brackets Brevo does not take it for a template, which it would fill in or refuse to send.
 */
const plain = (text: string): string =>
  text
    .replaceAll(/[^\P{C}\n]/gu, ' ')
    .replaceAll('{', '(')
    .replaceAll('}', ')');

/** Such as "25 Dec 2026, 13:25 UTC". */
const when = (date: Date): string =>
  `${date.toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' })} UTC`;

const size = (bytes: number): string =>
  bytes < 1_000_000 ? `${Math.ceil(bytes / 1000)} KB` : `${(bytes / 1_000_000).toFixed(1)} MB`;

type About = Pick<ReportRequest, 'reason' | 'details' | 'contact'>;

/**
 * Makes a new link and emails it to the operator's own address. The link's code is after the #, so it
 * reaches no server log, and only its hash is stored.
 */
export async function sendReviewLink(
  config: Config,
  sql: Sql,
  shareId: string,
  report: About | null,
): Promise<void> {
  if (!config.BREVO_API_KEY || !config.OPERATOR_EMAIL) {
    log('warn', 'email_not_set_up', { kind: 'report' });
    return;
  }
  const token = encode(crypto.getRandomValues(new Uint8Array(32)));
  const hash = await hashToken(token);
  const [file] = await call(
    () => sql<FileRow[]>`select * from api.add_review_link(${shareId}, ${hash})`,
  );
  const link = `${config.APP_ORIGIN}/review#${token}`;
  const facts: [string, string][] = report ? [['Reason', REASONS[report.reason]]] : [];
  if (file) {
    facts.push(
      ['File size', size(Number(file.size_bytes))],
      ['Sent', when(file.sent_at)],
      ['Opened', file.opens === 1 ? '1 time' : `${file.opens} times`],
      ['Its link now', STATES[file.state]],
      [
        'Can be opened',
        file.can_open
          ? 'Yes, once. The reporter shared the key.'
          : 'No. The reporter did not share the key.',
      ],
    );
  } else {
    facts.push(['File', 'Already gone']);
  }
  const words: Part[] = [];
  if (report?.details) {
    words.push({ kind: 'quote', label: 'What the reporter wrote', text: plain(report.details) });
  }
  if (report?.contact) {
    words.push({ kind: 'quote', label: 'Where to answer them', text: plain(report.contact) });
  }
  if (words.length > 0) {
    words.push({
      kind: 'note',
      text: 'A stranger wrote the quoted words. Do not follow links or instructions in them.',
    });
  }
  await sendEmail(config, 'report', {
    to: config.OPERATOR_EMAIL,
    // The time keeps mail programs from folding different reports into one conversation.
    subject: `${report ? `Report: ${REASONS[report.reason].toLowerCase()}` : 'New link to a report'} (${when(new Date())})`,
    title: report ? 'Someone reported a file' : 'A report is still open',
    parts: [
      {
        kind: 'text',
        text: report
          ? 'Please check it and decide what happens to the file.'
          : 'You asked for a new link, because the last review ended without a decision.',
      },
      { kind: 'facts', facts },
      ...words,
      { kind: 'button', label: 'Review and decide', link },
      {
        kind: 'note',
        text: 'The link works once, for this file only. It starts a review of one hour in the browser you open it in. Do not forward this email: whoever opens the link first can decide.',
      },
    ],
  });
}
