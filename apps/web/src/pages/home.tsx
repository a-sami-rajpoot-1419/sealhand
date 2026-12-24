import { Link } from 'react-router';
import { Hero } from '@/components/hero';
import { PageMeta } from '@/components/page-meta';
import { SendPanel } from '@/features/send/send-panel';

const STEPS = [
  {
    title: 'You seal it',
    text: 'Your browser encrypts the file with a new key, before anything is uploaded.',
  },
  {
    title: 'You send the link',
    text: 'The key sits in the last part of the link. Browsers never send that part to us.',
  },
  {
    title: 'They break the seal',
    text: 'Their browser decrypts the file and checks that not a single byte has changed.',
  },
];

const VISIBLE = [
  ['The file and what is inside', false],
  ['Its name and type', false],
  ['The key or password', false],
  ['Your email and which files are yours, if you make an account', true],
  ['How big it is, and when it is sent and opened', true],
  ['Network addresses, while handling a request', true],
] as const;

const MORE = [
  {
    title: 'Send bank details that cannot be swapped',
    text: 'You sign them on your device. The person paying calls you, and you read out six words. If the words match, nobody changed the account number on the way.',
    to: '/account/payment',
    action: 'Send payment details',
  },
  {
    title: 'Let anyone send to you',
    text: 'Make a free account and share your inbox link. People need no account to send to it, and only you can open what they send.',
    to: '/account/inbox',
    action: 'Make your inbox link',
  },
  {
    title: 'Know that it was opened',
    text: 'Files sent from an account come back with a signed receipt. We keep it in a public log that we cannot quietly change.',
    to: '/receipts',
    action: 'See how receipts work',
  },
  {
    title: 'Leave whenever you like',
    text: 'Keep a locked copy and its key, and a free tool opens it on your own computer. You do not need us to stay around.',
    to: '/without-sealhand',
    action: 'Open files without us',
  },
  {
    title: 'See the numbers, also where we lose',
    text: 'We measured Sealhand against other encryption tools on the same computer, and publish the times, the memory and the commands to repeat it.',
    to: '/benchmarks',
    action: 'See the benchmarks',
  },
];

export function HomePage() {
  return (
    <>
      <PageMeta path="/" />
      <Hero
        size="large"
        title="Send files only they can open."
        lead="Sealhand locks your file or text on your own device and gives you a link. We store the locked copy and never hold the key."
      >
        <SendPanel />
      </Hero>

      <section id="how-it-works">
        <div className="mx-auto max-w-6xl px-5 py-16 sm:px-8 lg:py-20">
          <h2 className="text-3xl font-semibold sm:text-4xl">What happens to your file</h2>
          <ol className="mt-10 grid gap-10 md:grid-cols-3">
            {STEPS.map(({ title, text }) => (
              <li key={title} className="border-t-4 border-highlight pt-5">
                <h3 className="text-xl font-semibold">{title}</h3>
                <p className="mt-2 text-muted-foreground">{text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="mx-auto w-full max-w-6xl px-5 pb-16 sm:px-8 lg:pb-24">
        <h2 className="text-3xl font-semibold sm:text-4xl">More than a file link</h2>
        <ul className="mt-8 divide-y border-y">
          {MORE.map(({ title, text, to, action }) => (
            <li key={to} className="grid gap-x-12 gap-y-3 py-8 md:grid-cols-[5fr_7fr]">
              <h3 className="text-2xl font-semibold leading-snug">{title}</h3>
              <div>
                <p className="max-w-prose text-muted-foreground">{text}</p>
                <Link
                  to={to}
                  className="mt-3 inline-block font-medium underline underline-offset-4"
                >
                  {action}
                </Link>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className="bg-deep text-deep-foreground">
        <div className="mx-auto grid max-w-6xl gap-8 px-5 py-16 sm:px-8 lg:grid-cols-[1fr_minmax(0,34rem)] lg:gap-16 lg:py-24">
          <div>
            <h2 className="text-3xl font-semibold sm:text-4xl">What we can see</h2>
            <p className="mt-4 max-w-md text-deep-muted">
              No service sees nothing at all. This is the honest list, and the code behind it is
              public.
            </p>
          </div>
          <table className="w-full text-left text-base">
            <thead className="sr-only">
              <tr>
                <th scope="col">Information</th>
                <th scope="col">Can Sealhand see it?</th>
              </tr>
            </thead>
            <tbody>
              {VISIBLE.map(([what, seen]) => (
                <tr key={what} className="border-b border-deep-border">
                  <th scope="row" className="py-4 pr-6 font-normal">
                    {what}
                  </th>
                  <td
                    className={
                      seen
                        ? 'whitespace-nowrap py-4 font-medium'
                        : 'whitespace-nowrap py-4 font-medium text-highlight'
                    }
                  >
                    {seen ? 'We see this' : 'Hidden from us'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
