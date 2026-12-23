import { api } from '@/lib/api';
import type { OpenAccount } from './account-actions';
import { loadPayees } from '@/features/payment/payees';
import { openLabel } from './label';
import type { Share } from './use-shares';

/** Everything we store about an account, in readable form. File names are opened here. */
export async function exportData(email: string, account: OpenAccount): Promise<Blob> {
  const shares: Share[] = [];
  let before: string | null = null;
  do {
    const page = await api.listShares(before);
    shares.push(...page.shares);
    before = page.next;
  } while (before);
  const files = await Promise.all(
    shares.map(async (share) => {
      const { sealedLabel, ...details } = share;
      const label = sealedLabel && (await openLabel(account, share));
      return { name: label ? label.name : null, ...details };
    }),
  );
  const [{ payees }, inbox] = await Promise.all([loadPayees(account), api.getInbox()]);
  const data = {
    exportedAt: new Date().toISOString(),
    email,
    publicEncryptionKey: account.vault.keys.recipient,
    sentFiles: files,
    inbox: inbox.id,
    confirmedPayees: payees,
  };
  return new Blob([JSON.stringify(data, null, 2)]);
}
