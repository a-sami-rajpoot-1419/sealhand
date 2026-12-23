import { z } from 'zod';

const sample = z.object({
  engine: z.string(),
  method: z.string(),
  operation: z.enum(['encrypt', 'decrypt', 'password']),
  megabytes: z.number(),
  /** Every run, in the order they ran. */
  ms: z.array(z.number()),
});
const memory = z.object({
  engine: z.string(),
  method: z.string(),
  operation: z.enum(['encrypt', 'decrypt']),
  megabytes: z.number(),
  peakBytes: z.array(z.number()),
});
export const resultsSchema = z.object({
  date: z.string(),
  commit: z.string(),
  changed: z.boolean(),
  machine: z.object({
    cpu: z.string(),
    cores: z.number(),
    memoryGiB: z.number(),
    system: z.string(),
    governor: z.string().nullable(),
    node: z.string(),
    loadAtStart: z.number(),
  }),
  versions: z.record(z.string(), z.string()),
  samples: z.array(sample),
  memory: z.array(memory),
});
export type Results = z.infer<typeof resultsSchema>;
export type Sample = z.infer<typeof sample>;

/** Nearest rank, so every figure is one that was really measured. */
export function percentile(values: readonly number[], share: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  const value = sorted[Math.max(0, Math.ceil(share * sorted.length) - 1)];
  if (value === undefined) throw new Error('No values');
  return value;
}
