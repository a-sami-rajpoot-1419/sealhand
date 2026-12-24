import type { ReactNode } from 'react';
import { WithSide } from '@/components/side-notes';
import { WhenReady } from '@/components/when-ready';

interface AccountTaskProps {
  title: string;
  /** Explains the task, beside it. */
  intro: ReactNode;
  children: ReactNode;
}

/** A task inside the account: text on the left, the working part on a card on the right. */
export function AccountTask({ title, intro, children }: AccountTaskProps) {
  return (
    <WithSide>
      {(notes) => (
        <div className="mt-10 grid grid-cols-[minmax(0,1fr)] gap-x-14 gap-y-8 md:grid-cols-[minmax(0,1fr)_minmax(0,29rem)] md:grid-rows-[auto_1fr]">
          <div>
            <h1 className="text-4xl font-semibold">{title}</h1>
            <div className="mt-4">{intro}</div>
          </div>
          <div className="self-start rounded-2xl border bg-card p-5 shadow-sheet sm:p-7 md:col-start-2 md:row-span-2 md:row-start-1">
            <WhenReady>{children}</WhenReady>
          </div>
          <div className="empty:hidden">{notes}</div>
        </div>
      )}
    </WithSide>
  );
}
