import { type RefObject, useId } from 'react';
import { Label } from '@/components/ui/label';

interface TextEntryProps {
  ref: RefObject<HTMLTextAreaElement | null>;
  value: string;
  error: string | null;
  onValue: (value: string) => void;
}

/** Where someone types or pastes a text to seal. */
export function TextEntry({ ref, value, error, onValue }: TextEntryProps) {
  const id = useId();
  return (
    <div>
      <Label htmlFor={id}>Your text</Label>
      <textarea
        ref={ref}
        id={id}
        rows={6}
        autoComplete="off"
        value={value}
        aria-invalid={Boolean(error)}
        aria-describedby={`${id}-note`}
        className="mt-2 block w-full rounded-md border border-input bg-background px-3 py-2 text-base aria-invalid:border-destructive"
        onChange={(event) => {
          onValue(event.target.value);
        }}
      />
      <p
        id={`${id}-note`}
        className={`mt-1.5 text-sm ${error ? 'text-destructive' : 'text-muted-foreground'}`}
      >
        {error ?? 'A message, a password or a note. It is sealed like a file.'}
      </p>
    </div>
  );
}
