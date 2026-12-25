import type { Config } from './env.ts';
import { describeError, log } from './log.ts';

const ADDRESS = 'https://api.brevo.com/v3/smtp/email';
const TIMEOUT_MS = 10_000;

/** Emails are built from these parts, so the page and the plain text always say the same. */
export type Part =
  | { kind: 'text'; text: string }
  | { kind: 'facts'; facts: [label: string, value: string][] }
  /** Words of a stranger. They stay in a box of their own, marked as not ours. */
  | { kind: 'quote'; label: string; text: string }
  | { kind: 'button'; label: string; link: string }
  | { kind: 'note'; text: string };

interface Email {
  to: string;
  subject: string;
  title: string;
  parts: Part[];
}

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };

/** Every value goes through this. Brevo escapes nothing, so a stranger's text could become a link. */
const escape = (text: string): string => text.replaceAll(/[&<>"]/g, (sign) => ENTITIES[sign] ?? '');

function partAsText(part: Part): string {
  switch (part.kind) {
    case 'facts':
      return part.facts.map(([label, value]) => `${label}: ${value}`).join('\n');
    case 'quote':
      return `${part.label}:\n${part.text.replaceAll(/^/gm, '> ')}`;
    case 'button':
      return `${part.label}:\n${part.link}`;
    default:
      return part.text;
  }
}

// Mail programs ignore style sheets and custom properties, so the site's colours are repeated here.
const INK = '#18204a';
const PENCIL = '#505878';
const CREASE = '#d6dbeb';
const ROW = `padding:10px 0;border-bottom:1px solid ${CREASE};font-size:15px;line-height:22px;vertical-align:top`;

function partAsHtml(part: Part): string {
  switch (part.kind) {
    case 'text':
      return `<p style="margin:0 0 20px;font-size:16px;line-height:24px">${escape(part.text)}</p>`;
    case 'facts': {
      const rows = part.facts.map(
        ([label, value]) =>
          `<tr><td width="130" style="${ROW};color:${PENCIL}">${escape(label)}</td><td style="${ROW};font-weight:600">${escape(value)}</td></tr>`,
      );
      return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 24px">${rows.join('')}</table>`;
    }
    case 'quote':
      return `<p style="margin:0 0 6px;font-size:14px;line-height:20px;color:${PENCIL}">${escape(part.label)}</p><div style="margin:0 0 24px;padding:12px 16px;background:#eceff8;border-left:4px solid #707997;font-size:15px;line-height:22px;white-space:pre-wrap;word-break:break-word">${escape(part.text)}</div>`;
    case 'button': {
      // Brevo sends clicks on the button through its own redirect, which some ad blockers stop. That is
      // why the address is there as well.
      const link = escape(part.link);
      return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 16px"><tr><td bgcolor="#25327a" style="border-radius:8px"><a href="${link}" style="display:inline-block;padding:14px 28px;font-size:16px;line-height:20px;font-weight:600;color:#ffffff;text-decoration:none">${escape(part.label)}</a></td></tr></table><p style="margin:0 0 24px;font-size:13px;line-height:20px;color:${PENCIL};word-break:break-all">If the button does not work, open this address:<br>${link}</p>`;
    }
    case 'note':
      return `<p style="margin:0 0 20px;font-size:13px;line-height:20px;color:${PENCIL}">${escape(part.text)}</p>`;
  }
}

/** Tables and inline styles, because that is what every mail program understands. No pictures. */
const asHtml = ({ title, parts }: Email): string =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escape(title)}</title></head><body style="margin:0;padding:0;background:#eceff8"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#eceff8"><tr><td align="center" style="padding:24px 12px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;text-align:left;color:${INK}"><tr><td bgcolor="#ffc53a" style="padding:14px 28px;border-radius:12px 12px 0 0;font-size:18px;line-height:24px;font-weight:700">Sealhand</td></tr><tr><td bgcolor="#ffffff" style="padding:28px 28px 20px;border-radius:0 0 12px 12px"><h1 style="margin:0 0 12px;font-size:22px;line-height:28px;font-weight:700">${escape(title)}</h1>${parts.map(partAsHtml).join('')}</td></tr></table></td></tr></table></body></html>`;

/**
 * Sends one email. It never throws, because nothing a visitor does should fail when an
 * email about it cannot be sent. Codes for signing in do not come from here: Supabase sends those.
 */
export async function sendEmail(config: Config, kind: string, email: Email): Promise<boolean> {
  if (!config.BREVO_API_KEY || !config.OPERATOR_EMAIL) {
    log('warn', 'email_not_set_up', { kind });
    return false;
  }
  try {
    const response = await fetch(ADDRESS, {
      method: 'POST',
      headers: { 'api-key': config.BREVO_API_KEY, 'content-type': 'application/json' },
      body: JSON.stringify({
        sender: { name: 'Sealhand', email: config.OPERATOR_EMAIL },
        to: [{ email: email.to }],
        subject: email.subject,
        textContent: [email.title, ...email.parts.map(partAsText)].join('\n\n'),
        htmlContent: asHtml(email),
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    await response.body?.cancel();
    // The answer can repeat the address, so only its status is logged.
    if (!response.ok) throw new Error(`email service status ${response.status}`);
    return true;
  } catch (error) {
    log('error', 'email_failed', { kind, error: describeError(error) });
    return false;
  }
}
