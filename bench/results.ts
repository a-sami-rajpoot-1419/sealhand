export interface Sample {
  engine: string;
  method: string;
  operation: 'encrypt' | 'decrypt' | 'password';
  megabytes: number;
  /** Every run, in the order they ran. */
  ms: number[];
}

export interface Results {
  date: string;
  commit: string;
  /** Whether the measured code differed from that commit. */
  changed: boolean;
  /** What a reader has to know about this run, such as results that were left out. */
  note?: string;
  machine: {
    cpu: string;
    cores: number;
    memoryGiB: number;
    system: string;
    governor: string | null;
    node: string;
    loadAtStart: number;
  };
  versions: Record<string, string>;
  samples: Sample[];
  memory: {
    engine: string;
    method: string;
    operation: 'encrypt' | 'decrypt';
    megabytes: number;
    peakBytes: number[];
  }[];
}

/** Nearest rank, so every figure is one that was really measured. */
export function percentile(values: readonly number[], share: number): number {
  const sorted = values.toSorted((a, b) => a - b);
  const value = sorted[Math.max(0, Math.ceil(share * sorted.length) - 1)];
  if (value === undefined) throw new Error('No values');
  return value;
}
