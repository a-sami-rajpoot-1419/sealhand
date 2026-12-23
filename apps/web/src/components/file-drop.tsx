import { FileUp } from 'lucide-react';
import { useId, useState } from 'react';
import { cn } from '@/lib/cn';

interface FileDropProps {
  title: string;
  /** Follows "or drop it here." */
  detail: string;
  onFiles: (files: File[]) => void;
}

export function FileDrop({ title, detail, onFiles }: FileDropProps) {
  const id = useId();
  const [over, setOver] = useState(false);
  const leave = (): void => {
    setOver(false);
  };

  return (
    <div
      className={cn(
        'relative flex min-h-64 flex-col items-center justify-center gap-3 rounded-lg border-2 border-dashed border-input/60 px-6 text-center transition-colors hover:border-primary hover:bg-secondary/50',
        'has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring',
        over && 'border-solid border-primary bg-secondary',
      )}
    >
      <FileUp aria-hidden className="size-8 text-primary" strokeWidth={1.6} />
      <label htmlFor={id} className="text-xl font-semibold tracking-tight">
        {title}
      </label>
      <p id={`${id}-help`} className="text-base text-muted-foreground">
        or drop it here. {detail}
      </p>
      {/* Covers the whole area, because browsers already accept clicks and drops on a file input.
          It takes several files only so we can explain the limit instead of dropping some. */}
      <input
        id={id}
        type="file"
        multiple
        aria-describedby={`${id}-help`}
        className="absolute inset-0 cursor-pointer opacity-0"
        onDragEnter={() => {
          setOver(true);
        }}
        onDragLeave={leave}
        onDrop={leave}
        onChange={(event) => {
          const files = [...(event.currentTarget.files ?? [])];
          // Lets the same file be chosen again after it is removed.
          event.currentTarget.value = '';
          onFiles(files);
        }}
      />
    </div>
  );
}
