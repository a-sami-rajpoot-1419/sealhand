import { LOGO } from '@/lib/logo';

/** Decoration only: always shown next to the name. The band takes the colour of the text around it. */
export function Logo({ className }: { className?: string }) {
  const { band, shoulders, face } = LOGO;
  return (
    <svg viewBox={LOGO.viewBox} className={className} aria-hidden>
      <circle
        cx={band.cx}
        cy={band.cy}
        r={band.r}
        fill="none"
        stroke="currentColor"
        strokeWidth={band.width}
      />
      <path d={shoulders} fill="currentColor" />
      <rect {...face} fill="var(--wax)" />
    </svg>
  );
}
