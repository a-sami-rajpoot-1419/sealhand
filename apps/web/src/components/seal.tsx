import { useId } from 'react';
import { drawSeal } from '@/lib/seal';

interface SealProps {
  /** At least 16 bytes. The same bytes always draw the same seal. */
  seed: Uint8Array;
  /** Read out by screen readers. Leave out when the seal is only decoration. */
  label?: string;
  className?: string;
}

/** A wax seal drawn from a file's fingerprint, so both sides can compare it at a glance. */
export function Seal({ seed, label, className }: SealProps) {
  const id = useId();
  const { edge, spokes, rings, dots } = drawSeal(seed);
  return (
    <svg
      viewBox="-60 -60 120 120"
      className={className}
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
    >
      <defs>
        <radialGradient id={id} cx="36%" cy="30%" r="78%">
          <stop offset="0" stopColor="var(--wax-light)" />
          <stop offset="0.55" stopColor="var(--wax)" />
          <stop offset="1" stopColor="var(--wax-deep)" />
        </radialGradient>
      </defs>
      <path d={edge} fill={`url(#${id})`} />
      <circle r="41" fill="var(--wax-face)" />
      <circle r="41" fill="none" stroke="var(--wax-deep)" strokeWidth="1.5" />
      <circle r="38.5" fill="none" stroke="var(--wax-light)" strokeWidth="1" />
      <g fill="none" stroke="var(--wax-line)" strokeWidth="2.4" strokeLinecap="round">
        {spokes.map((d) => (
          <path key={d} d={d} />
        ))}
        {rings.map((r) => (
          <circle key={r} r={r} strokeWidth="1.6" />
        ))}
      </g>
      <g fill="var(--wax-line)">
        {dots.map(([x, y, r]) => (
          <circle key={`${x},${y}`} cx={x} cy={y} r={r} />
        ))}
      </g>
    </svg>
  );
}
