import type { ReactNode } from 'react';
import { Link } from 'react-router';
import type { Block } from '@/content/legal';
import { fillIn } from '@/content/site';

const LINK = /\[([^\]]+)\]\(([^)]+)\)/g;
/** Not followed by "(", which would make it a link. */
const PLACEHOLDER = /(\[[^\]]+\](?!\())/;
const link = 'underline underline-offset-4';

const plain = (text: string): ReactNode[] =>
  text
    .split(PLACEHOLDER)
    .map((piece, i) => (PLACEHOLDER.test(piece) ? <mark key={i}>{piece}</mark> : piece));

/** Turns [text](/path) into links. Our own texts only, never anything a visitor wrote. */
function Inline({ text }: { text: string }) {
  const parts: ReactNode[] = [];
  let end = 0;
  const filled = fillIn(text);
  for (const match of filled.matchAll(LINK)) {
    const [all, label = '', to = ''] = match;
    parts.push(...plain(filled.slice(end, match.index)));
    parts.push(
      to.startsWith('/') ? (
        <Link key={match.index + 1000} to={to} className={link}>
          {label}
        </Link>
      ) : (
        <a key={match.index + 1000} href={to} rel="noreferrer" className={link}>
          {label}
        </a>
      ),
    );
    end = match.index + all.length;
  }
  parts.push(...plain(filled.slice(end)));
  return (
    <>
      {parts.map((part, i) => (
        <span key={i}>{part}</span>
      ))}
    </>
  );
}

export function Blocks({ blocks }: { blocks: readonly Block[] }) {
  return (
    <div className="space-y-4">
      {blocks.map((block, i) =>
        typeof block === 'string' ? (
          <p key={i}>
            <Inline text={block} />
          </p>
        ) : (
          <ul key={i} className="list-disc space-y-2 pl-6 marker:text-muted-foreground">
            {block.map((item) => (
              <li key={item}>
                <Inline text={item} />
              </li>
            ))}
          </ul>
        ),
      )}
    </div>
  );
}
