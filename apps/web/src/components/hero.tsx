import type { ReactNode } from 'react';
import { BackLink, type Parent } from '@/components/back-link';
import { SecurityTint } from '@/components/security-tint';
import { WithSide } from '@/components/side-notes';
import { WhenReady } from '@/components/when-ready';

interface HeroProps {
  title: string;
  lead: string;
  /** The working part of the page, shown on a white card. */
  children: ReactNode;
  /** The page above this one. Home has none. */
  back?: Parent;
  /** Home uses a larger heading than the task pages. */
  size?: 'large' | 'normal';
  /** Below the text on a wide screen, and below the card on a phone. */
  aside?: ReactNode;
}

export function Hero({ title, lead, children, back, size = 'normal', aside }: HeroProps) {
  const heading = size === 'large' ? 'sm:text-6xl lg:text-7xl' : 'sm:text-5xl lg:text-6xl';
  return (
    <section className="relative isolate flex-1 overflow-hidden bg-field text-field-foreground">
      <SecurityTint className="absolute inset-0 -z-10 opacity-15" />
      <WithSide>
        {(notes) => (
          <div className="mx-auto grid max-w-6xl grid-cols-[minmax(0,1fr)] gap-10 px-5 pb-20 pt-8 sm:px-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,30rem)] lg:grid-rows-[auto_1fr] lg:gap-x-16 lg:pb-28 lg:pt-16">
            <div className="max-w-xl lg:pt-10">
              {back && <BackLink {...back} className="text-field-foreground" />}
              <h1 className={`text-4xl font-semibold leading-[1.04] ${heading}`}>{title}</h1>
              <p className="mt-6 text-xl leading-relaxed text-field-muted">{lead}</p>
            </div>
            <div className="self-start rounded-2xl bg-card p-5 text-card-foreground shadow-sheet sm:p-8 lg:col-start-2 lg:row-span-2 lg:row-start-1">
              <WhenReady>{children}</WhenReady>
            </div>
            <div className="space-y-8 empty:hidden">
              {notes}
              {aside}
            </div>
          </div>
        )}
      </WithSide>
    </section>
  );
}
