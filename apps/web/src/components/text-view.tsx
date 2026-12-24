import { Check, Copy } from 'lucide-react';
import { useId } from 'react';
import { Button } from '@/components/ui/button';
import { COPY_BLOCKED, useCopy } from '@/hooks/use-copy';

/** Shows an opened text exactly as it was sent. It comes from a stranger, so it is never markup. */
export function TextView({ text }: { text: string }) {
  const id = useId();
  const { status, copy } = useCopy(text);
  return (
    <div>
      <p id={id} className="sr-only">
        The text they sent
      </p>
      <div className="group relative">
        {/* Focusable, so that a long text can be scrolled with the keyboard. */}
        <div
          role="region"
          aria-labelledby={id}
          // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- see above
          tabIndex={0}
          data-testid="opened-text"
          className="max-h-96 min-h-28 overflow-y-auto whitespace-pre-wrap break-words rounded-md border border-input bg-background px-4 py-3 pr-14"
        >
          {text}
        </div>
        {/* Appears on hover and for the keyboard. Always there on a touch screen, which has no hover. */}
        <Button
          variant="secondary"
          size="icon"
          aria-label={status === 'copied' ? 'Copied' : 'Copy the text'}
          className="absolute right-1.5 top-1.5 size-10 transition-opacity focus-visible:opacity-100 group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:hover)]:opacity-0"
          onClick={copy}
        >
          {status === 'copied' ? <Check /> : <Copy />}
        </Button>
      </div>
      <p role="status" className="mt-1.5 text-sm text-muted-foreground empty:hidden">
        {status === 'copied' && 'Copied.'}
        {status === 'blocked' && COPY_BLOCKED}
      </p>
    </div>
  );
}
