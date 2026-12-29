/** The part of sending that needs encryption code. Loaded when someone sends, not with the page. */
import { formatLink, randomBytes, toBase64Url } from '@sealhand/crypto';
import type { OpenAccount } from '@/features/account/account-actions';
import { sealLabel } from '@/features/account/label';
import { safeFileName } from '@/lib/file-name';
import { siteOrigin } from '@/lib/platform';
import type { SealedShare } from '@/workers/operations';
import type { SendOptions } from './use-send';

export const newManageToken = (): string => toBase64Url(randomBytes(32));

export const linkTo = (sealed: SealedShare): string =>
  formatLink(siteOrigin(), sealed.id, sealed.secret);

export async function shareRequest(
  sealed: SealedShare & { words?: string[] },
  name: string,
  manageToken: string,
  account: OpenAccount | null,
  options: SendOptions,
) {
  // Without an unlocked account there is nowhere safe to keep the receipt key.
  const history = account && {
    receiptKey: sealed.receiptKey,
    sealedLabel: await sealLabel(account, sealed.id, {
      name: safeFileName(name),
      digest: toBase64Url(sealed.digest),
      receiptKey: sealed.receiptKey,
      ...(sealed.words && { words: sealed.words }),
    }),
  };
  return {
    id: sealed.id,
    manageToken,
    ...sealed.tokens,
    ...(sealed.passwordSalt !== null && { passwordSalt: sealed.passwordSalt }),
    sealedIdentity: sealed.sealedIdentity,
    size: sealed.body.size,
    ...(options.once && { maxOpens: 1 }),
    ageSeconds: options.ageSeconds,
    ...history,
  };
}
