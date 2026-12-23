import { api } from '@/lib/api';
import type { OpenAccount } from './account-actions';
import { fileNameOf, type Share } from './use-shares';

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
      return { name: sealedLabel && (await fileNameOf(share, account)), ...details };
    }),
  );
  const data = {
    exportedAt: new Date().toISOString(),
    email,
    publicEncryptionKey: account.vault.keys.recipient,
    sentFiles: files,
  };
  return new Blob([JSON.stringify(data, null, 2)]);
}
