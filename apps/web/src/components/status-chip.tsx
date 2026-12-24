import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

export type Tone = 'good' | 'attention' | 'bad' | 'plain';

const TONES: Record<Tone, string> = {
  good: 'border-success/40 bg-success/10 text-success',
  attention: 'border-attention/40 bg-attention/10 text-attention',
  bad: 'border-destructive/40 bg-destructive/10 text-destructive',
  plain: 'border-input/40 bg-secondary text-foreground',
};

interface StatusChipProps {
  tone: Tone;
  icon?: LucideIcon;
  children: ReactNode;
}

/** The words always say it too, because not everybody can tell the colours apart. */
export function StatusChip({ tone, icon: Icon, children }: StatusChipProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-sm font-medium',
        TONES[tone],
      )}
    >
      {Icon && <Icon aria-hidden className="size-3.5 shrink-0" />}
      {children}
    </span>
  );
}
