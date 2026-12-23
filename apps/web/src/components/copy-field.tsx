import { Check, Copy } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/cn';

interface CopyFieldProps {
  label: string;
  value: string;
  /** For pages with several of these. The button then says "Copy" plus the label. */
  short?: boolean;
}

export function CopyField({ label, value, short = false }: CopyFieldProps) {
  const id = useId();
  const [status, setStatus] = useState<'idle' | 'copied' | 'blocked'>('idle');

  useEffect(() => {
    if (status !== 'copied') return;
    const timer = setTimeout(() => {
      setStatus('idle');
    }, 2500);
    return () => {
      clearTimeout(timer);
    };
  }, [status]);

  const copy = (): void => {
    navigator.clipboard.writeText(value).then(
      () => {
        setStatus('copied');
      },
      () => {
        setStatus('blocked');
      },
    );
  };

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
        {status === 'blocked' &&
          'Your browser blocked copying. Select the text and copy it yourself.'}
      </p>
    </div>
  );
}
