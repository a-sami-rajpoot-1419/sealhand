import type { ReactNode } from 'react';
import { Link } from 'react-router';

interface ArticleProps {
  title: string;
  lead: string;
  /** The page this one belongs to. */
  parent?: { to: string; label: string };
  children: ReactNode;
}

/** The frame of every page that is mostly text. */
export function Article({ title, lead, parent, children }: ArticleProps) {
  return (
    <article className="mx-auto w-full max-w-3xl px-5 py-14 sm:px-8">
      {parent && (
        <Link
          to={parent.to}
          className="mb-4 inline-block py-1 text-muted-foreground underline underline-offset-4"
        >
          {parent.label}
        </Link>
      )}
      <h1 className="text-balance text-4xl font-semibold sm:text-5xl">{title}</h1>
      <p className="mt-5 text-xl leading-relaxed text-muted-foreground">{lead}</p>
      {children}
    </article>
  );
}

export function LinkList({
  items,
}: {
  items: { to: string; title: string; text: string; note?: string }[];
}) {
  return (
    <ul className="mt-10 divide-y border-y">
      {items.map(({ to, title, text, note }) => (
        <li key={to} className="py-6">
          <h2 className="text-xl font-semibold">
            <Link to={to} className="underline-offset-4 hover:underline">
              {title}
            </Link>
          </h2>
          <p className="mt-1.5 text-muted-foreground">{text}</p>
          {note && <p className="mt-1.5 text-sm text-muted-foreground">{note}</p>}
        </li>
      ))}
    </ul>
  );
}
