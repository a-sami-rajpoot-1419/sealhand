import { useId } from 'react';

const PERIOD = 96;
const BAND = 48;
const LINES = 6;

/** One full sine wave. Its ends match, so tiles join without a visible seam. */
function wave(phase: number): string {
  const steps = 24;
  return Array.from({ length: steps + 1 }, (_, i) => {
    const x = (i / steps) * PERIOD;
    const y = BAND / 2 + Math.sin((i / steps) * 2 * Math.PI + phase) * BAND * 0.42;
    return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`;
  }).join('');
}

const WAVES = Array.from({ length: LINES }, (_, i) => wave((i / LINES) * 2 * Math.PI));

/** The interlaced lines printed inside security envelopes, which stop anyone reading through. */
export function SecurityTint({ className }: { className?: string }) {
  const id = useId();
  return (
    <svg aria-hidden className={className} width="100%" height="100%">
      <defs>
        <pattern id={id} width={PERIOD} height={BAND} patternUnits="userSpaceOnUse">
          {WAVES.map((d) => (
            <path key={d} d={d} fill="none" stroke="currentColor" strokeWidth="1" />
          ))}
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill={`url(#${id})`} />
    </svg>
  );
}
