import { SecurityTint } from '@/components/security-tint';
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
  ['How big it is, and when it is sent and opened', true],
  ['Network addresses, while handling a request', true],
] as const;

export function HomePage() {
  return (
    <>
      <section className="relative isolate overflow-hidden bg-field text-field-foreground">
        <SecurityTint className="absolute inset-0 -z-10 opacity-15" />
        <div className="mx-auto grid max-w-6xl grid-cols-[minmax(0,1fr)] gap-10 px-5 pb-20 pt-8 sm:px-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,30rem)] lg:gap-16 lg:pb-28 lg:pt-16">
          <div className="max-w-xl lg:pt-10">
            <h1 className="text-5xl font-semibold leading-[1.04] sm:text-6xl lg:text-7xl">
              Send files only they can open.
            </h1>
            <p className="mt-6 text-xl leading-relaxed text-field-muted">
              Sealhand locks your file on your own device and gives you a link. We store the locked
              copy and never hold the key.
            </p>
          </div>
          <div className="rounded-2xl bg-card p-5 text-card-foreground shadow-sheet sm:p-8">
            <SendPanel />
          </div>
        </div>
      </section>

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
