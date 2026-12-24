import { Check } from 'lucide-react';
import { createContext, type ReactNode, useContext, useState } from 'react';
import { createPortal } from 'react-dom';

const Side = createContext<HTMLElement | null>(null);

interface WithSideProps {
  /** Gets the place for the notes, to put anywhere in the layout. */
  children: (place: ReactNode) => ReactNode;
}

/** Lets the working part of a page put things that never change beside it, instead of below it. */
export function WithSide({ children }: WithSideProps) {
  const [place, setPlace] = useState<HTMLElement | null>(null);
  return <Side value={place}>{children(<div ref={setPlace} className="empty:hidden" />)}</Side>;
}

/** Good to know, but nothing to press or to keep an eye on. */
export function SideNotes({ title, notes }: { title: string; notes: readonly ReactNode[] }) {
  const place = useContext(Side);
  if (!place) return null;
  return createPortal(
    <section className="max-w-xl">
      <h2 className="text-lg font-semibold">{title}</h2>
      <ul className="mt-3 space-y-3">
        {notes.map((note, i) => (
          // The list is written by hand and never changes its order.
          <li key={i} className="flex gap-3">
            <Check aria-hidden className="mt-1 size-5 shrink-0" strokeWidth={2.5} />
            <span className="min-w-0">{note}</span>
          </li>
        ))}
      </ul>
    </section>,
    place,
  );
}
