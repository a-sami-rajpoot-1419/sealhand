import { Check, Copy, Download } from 'lucide-react';
import { type ReactNode, useId, useState } from 'react';
import { FocusHeading } from '@/components/focus-heading';
import { FormError } from '@/components/form-error';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/cn';
import { saveBlob } from '@/lib/download';

interface KeepSafeProps {
  title: string;
  text: string;
  /** What must be kept, as it is shown. */
  children: ReactNode;
  copied: string;
  file: { name: string; lines: string[] };
  promise: string;
  onDone: () => void;
}

/**
 * For something we show once and cannot look up later. Going on needs two things: a copy was really
 * made, and the person says where it is.
 */
export function KeepSafe({ title, text, children, copied, file, promise, onDone }: KeepSafeProps) {
  const id = useId();
  const [kept, setKept] = useState<'copied' | 'saved' | null>(null);
  const [promised, setPromised] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const copy = (): void => {
    navigator.clipboard.writeText(copied).then(
      () => {
        setKept('copied');
        setProblem(null);
      },
      () => {
        setProblem('Your browser blocked copying. Save it as a file instead.');
      },
    );
  };

  return (
    <div className="space-y-6">
      <div>
        <FocusHeading>{title}</FocusHeading>
        <p className="mt-2 text-muted-foreground">{text}</p>
      </div>
      {children}
      <div className="grid gap-2 sm:grid-cols-2">
        <Button variant="outline" onClick={copy}>
          {kept === 'copied' ? <Check /> : <Copy />}
          {kept === 'copied' ? 'Copied' : 'Copy'}
        </Button>
        <Button
          variant="outline"
          onClick={() => {
            saveBlob(new Blob([file.lines.join('\n')]), file.name);
            setKept('saved');
          }}
        >
          {kept === 'saved' ? <Check /> : <Download />}
          Save as a file
        </Button>
      </div>
      <FormError message={problem} />
      <div>
        <label
          htmlFor={id}
          className={cn(
            'flex items-start gap-3',
            kept ? 'cursor-pointer' : 'text-muted-foreground',
          )}
        >
          <input
            id={id}
            type="checkbox"
            checked={promised}
            disabled={!kept}
            aria-describedby={`${id}-hint`}
            onChange={(event) => {
              setPromised(event.target.checked);
            }}
            className="mt-1 size-5 shrink-0 accent-primary"
          />
          <span>{promise}</span>
        </label>
        <p id={`${id}-hint`} className="mt-1.5 pl-8 text-sm text-muted-foreground empty:hidden">
          {!kept && 'Copy it or save it as a file first.'}
        </p>
      </div>
      <Button size="lg" className="w-full" disabled={!promised} onClick={onDone}>
        Continue
      </Button>
    </div>
  );
}
