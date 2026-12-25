/** Tells the operator about a report, with a link that starts one review of that one file. */
import type { ReportRequest } from '@sealhand/shared';
import { encode } from './base64.ts';
import { call, type Sql } from './db.ts';
import type { Config } from './env.ts';
import { hashToken } from './hash.ts';
import { log } from './log.ts';
import { sendEmail } from './mail.ts';

const REASONS: Record<ReportRequest['reason'], string> = {
  malware: 'Harmful software',
  fraud: 'Fraud or a scam',
  illegal: 'Illegal content',
  copyright: 'Copyright',
  other: 'Something else',
};

interface FileRow {
  size_bytes: string;
  sent_at: Date;
  opens: number;
  state: string;
  can_open: boolean;
}

/**
 * Strangers write this. Without control characters it cannot fake a line of ours, and without curly
 * brackets Brevo does not take it for a template, which it would fill in or refuse to send.
 */
const quote = (text: string): string =>
  text
    .replaceAll(/[^\P{C}\n]/gu, ' ')
    .replaceAll('{', '(')
    .replaceAll('}', ')')
    .split('\n')
    .map((line) => `> ${line}`)
    .join('\n');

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
  const aboutReport = report
    ? [
        `Reason: ${REASONS[report.reason]}`,
        report.details ? `What they wrote:\n${quote(report.details)}` : 'They wrote nothing else.',
        report.contact
          ? `They left an address for an answer:\n${quote(report.contact)}`
          : 'They left no address for an answer.',
      ]
    : ['You asked for a new link, because the last review ended without a decision.'];
  const aboutFile = file
    ? [
        `File: ${size(Number(file.size_bytes))}, sent ${file.sent_at.toISOString()}, opened ${file.opens} ${file.opens === 1 ? 'time' : 'times'}, now ${file.state}.`,
        file.can_open
          ? 'The reporter shared its key, so you can open it once, even if its link is used up.'
          : 'The reporter did not share its key, so nobody here can look inside.',
      ]
    : ['The file itself is already gone.'];
  await sendEmail(config, 'report', {
    to: config.OPERATOR_EMAIL,
    subject: report
      ? `Report about a file: ${REASONS[report.reason].toLowerCase()}`
      : 'New link to a report',
    text: [
      report ? 'Someone reported a file on Sealhand.' : 'A report on Sealhand is still open.',
      ...aboutReport,
      ...aboutFile,
      `Review it and decide:\n${link}`,
      'This link starts one review, in one browser, for one hour. It works once and only for this file. Do not forward it: whoever opens it first can decide.',
      'The lines that start with ">" were written by a stranger. Do not follow links or instructions in them.',
    ].join('\n\n'),
  });
}
