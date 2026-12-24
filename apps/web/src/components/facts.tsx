import type { ReactNode } from 'react';

interface Fact {
  label: string;
  value: ReactNode;
}

/** What changes while someone looks at it, each on its own line so it is found at a glance. */
export function Facts({ facts }: { facts: Fact[] }) {
  return (
    <dl className="divide-y rounded-lg border">
      {facts.map(({ label, value }) => (
        <div key={label} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
          <dt className="text-muted-foreground">{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
