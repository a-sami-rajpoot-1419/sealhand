import type { ShareState } from '@sealhand/shared';

export type EndedState = Exclude<ShareState, 'ready' | 'uploading'>;

/** How each ending is told to the sender. `short` fits in a list. */
export const ENDINGS: Record<EndedState, { short: string; title: string; text: string }> = {
  consumed: {
    short: 'Opened, link used up',
    title: 'It was opened',
    text: 'The link worked as often as you allowed, so it opens nothing any more. The stored copy will be deleted.',
  },
  expired: {
    short: 'Expired',
    title: 'This link has expired',
    text: 'Its time is over, so it opens nothing any more. The stored copy will be deleted.',
  },
  revoked: {
    short: 'Stopped',
    title: 'Link stopped',
    text: 'Nobody can open it any more, and the stored copy will be deleted.',
  },
  removed: {
    short: 'Removed after a report',
    title: 'We removed this after a report',
    text: 'Nobody can open it any more. If this is a mistake, the page about reports and takedowns says how to object.',
  },
  guessed: {
    short: 'Ended after 20 wrong passwords',
    title: 'Ended after 20 wrong passwords',
    text: 'Someone who has the link kept guessing, so we ended it. Nobody got in with those guesses. Send a new link, and check that you send it to the right person.',
  },
};

export const isEnded = (state: ShareState): state is EndedState =>
  state !== 'ready' && state !== 'uploading';

export function openedText(opens: number): string {
  if (opens === 0) return 'Not opened yet';
  return opens === 1 ? 'Opened once' : `Opened ${opens} times`;
}
