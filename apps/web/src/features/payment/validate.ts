import { type PaymentDetails, paymentDetails } from '@sealhand/crypto';
import { isExample, type Kind, KINDS } from './account-kinds';

export interface PaymentText {
  payee: string;
  amount: string;
  reference: string;
}

const EXAMPLE = 'That is only our example. Enter your own.';

/** Checks every field and returns either the cleaned details or a message for each problem. */
export function validate(
  text: PaymentText,
  kind: Kind,
  values: Record<string, string>,
): { details: PaymentDetails | null; problems: Record<string, string> } {
  // Every field of the kind is present, so an empty one gets its own message.
  const account = Object.fromEntries(
    KINDS[kind].fields.map(({ name }) => [name, values[name] ?? '']),
  );
  const problems: Record<string, string> = {};
  for (const { name } of KINDS[kind].fields) {
    if (isExample(kind, name, values[name] ?? '')) problems[name] = EXAMPLE;
  }
  const result = paymentDetails.safeParse({ ...text, account: { kind, ...account } });
  if (!result.success) {
    for (const { path, message } of result.error.issues) problems[String(path.at(-1))] ??= message;
  }
  const fine = result.success && Object.keys(problems).length === 0;
  return { details: fine ? result.data : null, problems };
}
