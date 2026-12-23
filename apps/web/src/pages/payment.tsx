import { PageMeta } from '@/components/page-meta';
import { useAccount } from '@/features/account/account-context';
import { UnlockForm } from '@/features/account/unlock-form';
import { PaymentForm } from '@/features/payment/payment-form';

const STEPS = [
  'You fill in where the money should go. Your device signs it with a key only you have.',
  'They open the link and call you on a number they already know.',
  'You read them six words. If theirs match, nobody changed the details on the way.',
];

export function PaymentPage() {
  const { account } = useAccount();
  return (
    <>
      <PageMeta title="Send payment details" indexed={false} />
      <h1 className="mt-10 text-4xl font-semibold">Send payment details</h1>
      <div className="mt-8 grid grid-cols-[minmax(0,1fr)] gap-10 md:grid-cols-[minmax(0,1fr)_minmax(0,28rem)] md:gap-14">
        <div>
          <ol className="space-y-4">
            {STEPS.map((step, i) => (
              <li key={step} className="flex gap-4">
                <span aria-hidden className="text-2xl font-semibold leading-tight">
                  {i + 1}
                </span>
                {step}
              </li>
            ))}
          </ol>
          <p className="mt-8 border-l-4 border-highlight pl-4 text-muted-foreground">
            Sealhand moves no money. We check that a number is well formed, not who owns the
            account.
          </p>
        </div>
        {account ? (
          <PaymentForm />
        ) : (
          <UnlockForm reason="Your signing key is locked. Enter your password to use it." />
        )}
      </div>
    </>
  );
}
