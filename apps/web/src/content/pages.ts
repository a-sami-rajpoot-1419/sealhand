export interface PageInfo {
  title: string;
  description: string;
  /** Pages with only a form are pre-rendered, but have nothing for a search result. */
  indexed?: false;
}

/**
 * Pages that are the same for everyone, and are built as finished files. The articles under /help
 * and /legal bring their own details, so that other pages need not load all their text.
 */
export const PAGES: Record<string, PageInfo> = {
  '/': {
    title: 'Sealhand: send files only they can open',
    description:
      'Send files, texts and payment details that only the right person can open. Encrypted in your browser, free, no account needed up to 25 MB.',
  },
  '/lock': {
    title: 'Lock a file with a password on your device',
    description:
      'Encrypt a file with a password in your browser. Nothing is uploaded, and the free age tool can open it without us.',
  },
  '/receipts': {
    title: 'Check a receipt',
    description:
      'Check that a Sealhand receipt is real: its signature, the file it belongs to, and its place in a public log that shows later changes.',
  },
  '/without-sealhand': {
    title: 'Open your files without Sealhand',
    description:
      'Open files locked by Sealhand on your own computer with the free age tool, even if this site is gone. Three steps and one command.',
  },
  '/benchmarks': {
    title: 'Sealhand benchmarks: how fast is it?',
    description:
      'Measured times and memory for encrypting files with Sealhand, age, hat.sh and the browser itself, and the size limits of other services.',
  },
  '/about': {
    title: 'Who makes Sealhand',
    description:
      'Sealhand is made by Abdul Sami, an independent developer. Who is behind it, what it is, what it is not, and how to get in touch.',
  },
  '/report': {
    title: 'Report a file',
    description:
      'Tell us about a harmful, fraudulent or stolen file that was sent through Sealhand. We can stop the link, and check the file if you let us.',
  },
  '/sign-up': {
    title: 'Create a free account',
    description:
      'A free Sealhand account sends files up to 50 MB for 7 days, shows when they were opened, and gives you an inbox only you can open.',
  },
  '/sign-in': { title: 'Sign in', description: 'Sign in to your account.', indexed: false },
  '/recover': {
    title: 'Recover your account',
    description: 'Use your recovery key to choose a new password.',
    indexed: false,
  },
  '/help': {
    title: 'Help',
    description:
      'Short answers about sending files, encryption, payment details, receipts, limits and what to do when a link does not work.',
  },
  '/legal': {
    title: 'Legal',
    description:
      'The terms, privacy policy and other rules of Sealhand, with the date of each version.',
  },
};
