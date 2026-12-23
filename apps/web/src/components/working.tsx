import { FocusHeading } from '@/components/focus-heading';
import { Button } from '@/components/ui/button';

interface WorkingProps {
  title: string;
  detail: string;
  /** 0 to 1. */
  progress: number;
  onCancel: () => void;
}

export function Working({ title, detail, progress, onCancel }: WorkingProps) {
  const percent = Math.min(100, Math.round(progress * 100));
  return (
    <div className="flex min-h-64 flex-col justify-center">
      <FocusHeading key={title}>{title}</FocusHeading>
      <p className="mt-1 text-muted-foreground">{detail}</p>
      <progress className="sr-only" aria-label={title} value={percent} max={100} />
      <div aria-hidden className="mt-6 h-2 overflow-hidden rounded-full bg-secondary">
        <div
          className="h-full rounded-full bg-primary transition-[width] duration-300"
          style={{ width: `${percent}%` }}
        />
      </div>
      <Button variant="outline" className="mt-6 self-start" onClick={onCancel}>
        Cancel
      </Button>
    </div>
  );
}
