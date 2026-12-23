import type { PaymentAccount } from '@sealhand/crypto';

export type Kind = PaymentAccount['kind'];

interface KindInfo {
  title: string;
  fields: { name: string; label: string; numeric?: boolean }[];
}

export const KINDS: Record<Kind, KindInfo> = {
  iban: { title: 'Bank account with an IBAN', fields: [{ name: 'iban', label: 'IBAN' }] },
  us: {
    title: 'US bank account',
    fields: [
      { name: 'routing', label: 'Routing number', numeric: true },
      { name: 'account', label: 'Account number', numeric: true },
    ],
  },
  uk: {
    title: 'UK bank account',
    fields: [
      { name: 'sortCode', label: 'Sort code', numeric: true },
      { name: 'account', label: 'Account number', numeric: true },
    ],
  },
  bitcoin: { title: 'Bitcoin wallet', fields: [{ name: 'address', label: 'Bitcoin address' }] },
  ethereum: { title: 'Ethereum wallet', fields: [{ name: 'address', label: 'Ethereum address' }] },
};

/** The label and value of every field, ready to show. */
export function accountLines(account: PaymentAccount): { label: string; value: string }[] {
  const values: Record<string, string> = account;
  return KINDS[account.kind].fields.map(({ name, label }) => ({
    label,
    value: values[name] ?? '',
  }));
}
