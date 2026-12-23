import { Check, Copy } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

interface CopyFieldProps {
  label: string;
  value: string;
}

export function CopyField({ label, value }: CopyFieldProps) {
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
      <div className="mt-2 flex flex-col gap-2 sm:flex-row">
        <Input
          id={id}
          readOnly
          value={value}
          className="font-mono text-sm"
          onFocus={(event) => {
            event.currentTarget.select();
          }}
        />
        <Button onClick={copy} className="min-w-32 shrink-0">
          {status === 'copied' ? <Check /> : <Copy />}
          {status === 'copied' ? 'Copied' : 'Copy link'}
        </Button>
      </div>
      <p role="status" className="mt-1.5 text-sm text-muted-foreground empty:hidden">
        {status === 'blocked' &&
          'Your browser blocked copying. Select the link and copy it yourself.'}
      </p>
    </div>
  );
}
