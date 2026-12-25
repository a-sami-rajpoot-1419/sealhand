import { randomUUID } from 'node:crypto';
import { setting } from './settings.ts';

const MAIL = `${setting('MAILPIT_URL')}/api/v1`;

export const newEmail = (): string => `${randomUUID()}@example.test`;

interface Emailed {
  subject: string;
  code: string;
  /** Where the button leads, if there is one. */
  link: string | null;
}

export const emailedCode = async (email: string): Promise<string> => (await emailed(email)).code;

export async function emailed(email: string): Promise<Emailed> {
  for (let attempt = 0; attempt < 40; attempt++) {
    const query = new URLSearchParams({ query: `to:"${email}"` });
    const found = (await (await fetch(`${MAIL}/search?${query}`)).json()) as {
      messages: { ID: string }[];
    };
    const id = found.messages[0]?.ID;
    if (id) {
      const message = (await (await fetch(`${MAIL}/message/${id}`)).json()) as {
        Subject: string;
        Text: string;
        HTML: string;
      };
      await fetch(`${MAIL}/messages`, {
        method: 'DELETE',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ IDs: [id] }),
      });
      const code = /\b\d{8}\b/.exec(message.Text)?.[0];
      if (!code) throw new Error('No code in the email');
      const link =
        /<a\s[^>]*?href="([^"]+)"/.exec(message.HTML)?.[1]?.replaceAll('&amp;', '&') ?? null;
      return { subject: message.Subject, code, link };
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`No email arrived for ${email}`);
}

/** A freshly started Supabase sends its default email until it has loaded ours. */
export async function emailIsReady(): Promise<void> {
  const inbox = new URL('/api/v1/messages', setting('MAILPIT_URL'));
  const otp = new URL('/auth/v1/otp', setting('SUPABASE_URL'));
  for (let attempt = 0; attempt < 30; attempt++) {
    await fetch(otp, {
      method: 'POST',
      headers: { apikey: setting('SUPABASE_SECRET_KEY'), 'content-type': 'application/json' },
      body: JSON.stringify({ email: `${randomUUID()}@ready.test`, create_user: true }),
    });
    const { messages } = (await (await fetch(inbox)).json()) as { messages: { Snippet: string }[] };
    if (/\b\d{8}\b/.test(messages[0]?.Snippet ?? '')) return;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error('Supabase never sent an email with a code. Check supabase/templates');
}
