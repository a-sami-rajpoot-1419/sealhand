import type { PaymentAccount } from '@sealhand/crypto';

export type Kind = PaymentAccount['kind'];

interface KindField {
  name: string;
  label: string;
  /** Shown while the field is empty, and refused when somebody types it. */
  example: string;
  help?: string;
  numeric?: boolean;
  long?: boolean;
}

interface KindInfo {
  title: string;
  fields: KindField[];
}

export const KINDS: Record<Kind, KindInfo> = {
  iban: {
    title: 'Bank account with an IBAN',
    fields: [
      {
        name: 'iban',
        label: 'IBAN',
        example: 'PK36 SCBL 0000 0011 2345 6702',
        help: 'We check the length for its country, and that it has no typo.',
      },
    ],
  },
  us: {
    title: 'US bank account',
    fields: [
      {
        name: 'routing',
        label: 'Routing number',
        example: '123456780',
        help: '9 digits.',
        numeric: true,
      },
      {
        name: 'account',
        label: 'Account number',
        example: '000123456789',
        help: '4 to 17 digits.',
        numeric: true,
      },
    ],
  },
  uk: {
    title: 'UK bank account',
    fields: [
      {
        name: 'sortCode',
        label: 'Sort code',
        example: '12-34-56',
        help: '6 digits.',
        numeric: true,
      },
      {
        name: 'account',
        label: 'Account number',
        example: '12345678',
        help: '8 digits.',
        numeric: true,
      },
    ],
  },
  bitcoin: {
    title: 'Bitcoin wallet',
    fields: [
      {
        name: 'address',
        label: 'Bitcoin address',
        example: 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4',
        help: 'Starts with 1, 3 or bc1.',
      },
    ],
  },
  ethereum: {
    title: 'Ethereum wallet',
    fields: [
      {
        name: 'address',
        label: 'Ethereum address',
        example: '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed',
        help: 'Starts with 0x. Copy it with its capital letters.',
      },
    ],
  },
  other: {
    title: 'Something else',
    fields: [
      {
        name: 'text',
        label: 'Where the money goes',
        example: 'Easypaisa account 0300 0000000, in the name of Ana Khan',
        help: 'A mobile wallet, a bank with other numbers, or anything else. We cannot check this for typos, so read it again yourself.',
        long: true,
      },
    ],
  },
};

const plain = (text: string): string => text.replace(/[\s-]/g, '').toUpperCase();

/** Whether someone typed our example instead of their own number. */
export function isExample(kind: Kind, name: string, value: string): boolean {
  const field = KINDS[kind].fields.find((entry) => entry.name === name);
  return field !== undefined && plain(field.example) === plain(value);
}

/** The label and value of every field, ready to show. */
export function accountLines(
  account: PaymentAccount,
): { label: string; value: string; long: boolean }[] {
  const values: Record<string, string> = account;
  return KINDS[account.kind].fields.map(({ name, label, long }) => ({
    label,
    value: values[name] ?? '',
    long: long === true,
  }));
}
