import published from '@sealhand/bench/published.json';
import { percentile } from '@sealhand/bench/results';
import type { ReactNode } from 'react';
import { BackLink, HOME } from '@/components/back-link';
import { PageMeta } from '@/components/page-meta';
import { SERVICES, SERVICES_CHECKED } from '@/content/services';
import { SITE } from '@/content/site';

const { samples, memory, machine, versions } = published;

const METHODS: Record<string, { name: string; note?: string }> = {
  sealhand: { name: 'Sealhand' },
  hat: { name: 'hat.sh' },
  webcrypto: { name: 'Built-in AES', note: 'not a file format' },
  age: { name: 'age', note: 'program on the computer' },
};
const ENGINES = {
  chromium: 'Chromium',
  firefox: 'Firefox',
  webkit: 'WebKit, the engine of Safari',
};
type Engine = keyof typeof ENGINES;
const isEngine = (name: string): name is Engine => name in ENGINES;

const day = new Intl.DateTimeFormat('en', { dateStyle: 'long', timeZone: 'UTC' });
const seconds = (ms: number): string =>
  ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`;

interface Row {
  key: string;
  name: string;
  note?: string;
  ms: readonly number[];
}

const rowsFor = (operation: string, megabytes: number, browser: Engine = 'chromium'): Row[] =>
  samples
    .filter((s) => s.operation === operation && s.megabytes === megabytes)
    .filter(({ engine }) => engine === browser || engine === 'native')
    .map(({ method, ms }) => ({ key: method, name: method, ...METHODS[method], ms }))
    .sort((a, b) => percentile(a.ms, 0.5) - percentile(b.ms, 0.5));

/** The bar is an SVG because our content policy refuses inline styles. */
function Times({ caption, rows }: { caption: string; rows: Row[] }) {
  const longest = Math.max(...rows.map(({ ms }) => percentile(ms, 0.5)));
  return (
    <table className="w-full text-left">
      <caption className="mb-3 text-left font-semibold">{caption}</caption>
      <thead className="sr-only">
        <tr>
          <th scope="col">Method</th>
          <th scope="col">Typical time</th>
          <th scope="col">Slow run</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(({ key, name, note, ms }) => {
          const middle = percentile(ms, 0.5);
          return (
            <tr key={key} className="border-t align-top">
              <th scope="row" className="py-3 pr-4 font-normal">
                <span className={key === 'sealhand' ? 'font-semibold' : ''}>{name}</span>
                {note && <span className="block text-sm text-muted-foreground">{note}</span>}
                <svg aria-hidden="true" className="mt-2 h-2 w-full" preserveAspectRatio="none">
                  <rect
                    width={`${((middle / longest) * 100).toFixed(1)}%`}
                    height="8"
                    className={key === 'sealhand' ? 'fill-primary' : 'fill-muted-foreground'}
                  />
                </svg>
              </th>
              <td className="py-3 text-right font-semibold whitespace-nowrap tabular-nums">
                {seconds(middle)}
              </td>
              <td className="hidden py-3 pl-6 text-right text-sm whitespace-nowrap text-muted-foreground tabular-nums sm:table-cell">
                95% within {seconds(percentile(ms, 0.95))}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-5 border-t pt-8">
      <h2 className="text-2xl font-semibold">{title}</h2>
      {children}
    </section>
  );
}

export function BenchmarksPage() {
  const passwords = samples
    .filter((s) => s.operation === 'password' && s.engine === 'chromium')
    .map(({ method, ms }) => ({
      key: method,
      name: METHODS[method]?.name ?? method,
      note: method === 'hat' ? '64 MiB, 2 passes' : '64 MiB, 3 passes',
      ms,
    }));
  const peaks = memory.filter((m) => m.operation === 'encrypt');

  return (
    <>
      <PageMeta path="/benchmarks" />
      <div className="mx-auto w-full max-w-3xl space-y-12 px-5 py-14 sm:px-8">
        <div>
          <BackLink {...HOME} />
          <h1 className="text-4xl font-semibold sm:text-5xl">How fast is it?</h1>
          <p className="mt-4 text-lg text-muted-foreground">
            Fast enough that the upload is what you wait for, but not the fastest. A program on your
            computer is many times faster than any web page.
          </p>
        </div>

        <Section title="Sealing and opening 50 MB">
          <p>The largest file you can send, in Chromium. Shorter is better.</p>
          <Times caption="Seal" rows={rowsFor('encrypt', 50)} />
          <Times caption="Open" rows={rowsFor('decrypt', 50)} />
          <p className="text-sm text-muted-foreground">
            hat.sh always works with a password, so its times include preparing one. We took out the
            half-second waits in its code. Saving and the network are not included for anyone.
          </p>
        </Section>

        <Section title="In other browsers">
          <p>The same 50 MB. In the engine of Safari, hat.sh seals it faster than we do.</p>
          <Times caption={`Seal in ${ENGINES.firefox}`} rows={rowsFor('encrypt', 50, 'firefox')} />
          <Times caption={`Seal in ${ENGINES.webkit}`} rows={rowsFor('encrypt', 50, 'webkit')} />
        </Section>

        <Section title="Locking large files on your own device">
          <p>
            With large files the password step hardly counts, and hat.sh is clearly faster than we
            are. We use the open age format so that you can open files without us, and pay for it
            here. These times are from Chromium.
          </p>
          <Times caption="Lock 250 MB" rows={rowsFor('encrypt', 250)} />
          <Times caption="Lock 1 GB" rows={rowsFor('encrypt', 1000)} />
        </Section>

        <Section title="Preparing a password">
          <p>
            This is slow on purpose. It makes guessing a stolen password expensive, so faster is not
            better here.
          </p>
          <Times caption="Turn a password into a key" rows={passwords} />
        </Section>

        <Section title="Memory for a file of 1 GB">
          <p>This is the most that all browser processes together used on top of an open page.</p>
          <ul className="space-y-2">
            {peaks
              .filter(({ method }) => method === 'sealhand' || method === 'hat' || method === 'age')
              .filter(({ method, engine }) => method !== 'hat' || engine === 'chromium')
              .map(({ method, engine, peakBytes }) => (
                <li key={method + engine} className="flex justify-between gap-4 border-t pt-2">
                  <span>
                    {METHODS[method]?.name}
                    {isEngine(engine) && ` in ${ENGINES[engine]}`}
                  </span>
                  <span className="font-semibold whitespace-nowrap tabular-nums">
                    {Math.round(percentile(peakBytes, 0.5) / 1e6)} MB
                  </span>
                </li>
              ))}
          </ul>
        </Section>

        <Section title="How we measured">
          <ul className="list-disc space-y-2 pl-5">
            <li>
              On {day.format(new Date(published.date))}, on one laptop: {machine.cpu},{' '}
              {machine.memoryGiB} GB of memory, {machine.system}. Yours will differ.
            </li>
            <li>
              Times are the middle of 20 runs, or 7 for 250 MB and 3 for 1 GB. Each run starts
              fresh, like a first visit.
            </li>
            <li>
              Chromium {versions.chromium}, Firefox {versions.firefox}, WebKit {versions.webkit},
              age {versions.age}, hat.sh at commit {versions.hat}.
            </li>
            <li>
              Every single run is in the{' '}
              <a
                href={`${SITE.source}/tree/main/bench`}
                rel="noreferrer"
                className="underline underline-offset-4"
              >
                source code
              </a>
              , with one command to repeat it.
            </li>
          </ul>
        </Section>

        <Section title="Other services">
          <p>
            All of these encrypt files before they leave your device. We did not time them, because
            that would mostly compare networks. If you need to send large files, they allow more
            than we do.
          </p>
          <ul className="space-y-4">
            {SERVICES.map(({ name, largest, kept, source }) => (
              <li key={name} className="border-t pt-4">
                <h3 className="font-semibold">
                  {source ? (
                    <a href={source} rel="noreferrer" className="underline underline-offset-4">
                      {name}
                    </a>
                  ) : (
                    name
                  )}
                </h3>
                <p>Size: {largest}.</p>
                <p>Kept for: {kept}.</p>
              </li>
            ))}
          </ul>
          <p className="text-sm text-muted-foreground">
            From their own pages on {day.format(new Date(SERVICES_CHECKED))}.
          </p>
        </Section>
      </div>
    </>
  );
}
