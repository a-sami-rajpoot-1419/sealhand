import { Check, Copy } from 'lucide-react';
import { useId } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { COPY_BLOCKED, useCopy } from '@/hooks/use-copy';
import { cn } from '@/lib/cn';

interface CopyFieldProps {
  label: string;
  value: string;
  /** For pages with several of these. The button then says "Copy" plus the label. */
  short?: boolean;
}

export function CopyField({ label, value, short = false }: CopyFieldProps) {
  const id = useId();
  const { status, copy } = useCopy(value);

  return (
    <div>
      <Label htmlFor={id}>{label}</Label>
      <div className={cn('mt-2 flex gap-2', !short && 'flex-col sm:flex-row')}>
        <Input
          id={id}
          readOnly
          value={value}
          className="font-mono md:text-sm"
          onFocus={(event) => {
            event.currentTarget.select();
          }}
        />
        <Button
          onClick={copy}
          aria-label={short && status !== 'copied' ? `Copy ${label}` : undefined}
          variant={short ? 'secondary' : 'default'}
          className={cn('shrink-0', !short && 'min-w-32')}
        >
          {status === 'copied' ? <Check /> : <Copy />}
          {status === 'copied' ? 'Copied' : short ? 'Copy' : 'Copy link'}
        </Button>
      </div>
      <p role="status" className="mt-1.5 text-sm text-muted-foreground empty:hidden">
        {status === 'blocked' && COPY_BLOCKED}
      </p>
    </div>
  );
}
