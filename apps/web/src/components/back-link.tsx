import { ArrowLeft } from 'lucide-react';
import { Link } from 'react-router';
import { cn } from '@/lib/cn';

export interface Parent {
  to: string;
  label: string;
}

export const HOME: Parent = { to: '/', label: 'Home' };

/** Leads to the page above this one, also for someone who arrived here from a search result. */
export function BackLink({ to, label, className }: Parent & { className?: string }) {
  return (
    <Link
      to={to}
      className={cn(
        'mb-6 inline-flex items-center gap-2 py-1.5 font-medium underline-offset-4 hover:underline',
        className,
      )}
    >
      <ArrowLeft aria-hidden className="size-[1.15em] shrink-0" />
      {label}
    </Link>
  );
}
