import { Check, Copy, Download } from 'lucide-react';
import { useId, useState } from 'react';
import { FocusHeading } from '@/components/focus-heading';
import { FormError } from '@/components/form-error';
import { Button } from '@/components/ui/button';
import { saveBlob } from '@/lib/download';

interface RecoveryKeyCardProps {
  recoveryKey: string;
  email: string;
  onDone: () => void;
}

export function RecoveryKeyCard({ recoveryKey, email, onDone }: RecoveryKeyCardProps) {
  const id = useId();
  const [copied, setCopied] = useState(false);
  const [saved, setSaved] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const copy = (): void => {
    navigator.clipboard.writeText(recoveryKey).then(
      () => {
        setCopied(true);
      },
      () => {
        setProblem('Your browser blocked copying. Save it as a file or write it down.');
      },
    );
  };

  const download = (): void => {
    const text = [
      'Sealhand recovery key',
      '',
      recoveryKey,
      '',
      `Account: ${email}`,
      'Anyone with this key and access to your email can open your account. Keep it private.',
      '',
    ].join('\n');
    saveBlob(new Blob([text]), 'sealhand-recovery-key.txt');
  };

  return (
    <div className="space-y-6">
      <div>
        <FocusHeading>Save your recovery key</FocusHeading>
        <p className="mt-2 text-muted-foreground">
          If you forget your password, this key is the only way back in. We do not have a copy, so
          we cannot send it to you later.
        </p>
      </div>
      <p
        data-testid="recovery-key"
        className="rounded-lg bg-secondary p-4 text-center font-mono text-lg leading-loose sm:px-[calc(50%-9rem)]"
      >
        {recoveryKey.split('-').map((group, index) => (
          <span key={`${index}-${group}`} className="inline-block">
            {group}
            {index < 9 && '-'}
          </span>
        ))}
      </p>
      <div className="grid gap-2 sm:grid-cols-2">
        <Button variant="outline" onClick={copy}>
          {copied ? <Check /> : <Copy />}
          {copied ? 'Copied' : 'Copy'}
        </Button>
        <Button variant="outline" onClick={download}>
          <Download />
          Save as a file
        </Button>
      </div>
      <FormError message={problem} />
      <label htmlFor={id} className="flex cursor-pointer items-start gap-3">
        <input
          id={id}
          type="checkbox"
          checked={saved}
          onChange={(event) => {
            setSaved(event.target.checked);
            setProblem(null);
          }}
          className="mt-1 size-5 shrink-0 accent-primary"
        />
        <span>I have saved it somewhere safe, away from this device.</span>
      </label>
      <Button
        size="lg"
        className="w-full"
        onClick={() => {
          if (saved) onDone();
          else setProblem('Save the key first, then tick the box.');
        }}
      >
        Continue
      </Button>
    </div>
  );
}
