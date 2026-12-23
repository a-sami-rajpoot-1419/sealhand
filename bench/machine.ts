import { execFileSync, spawn } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { cpus, loadavg, release, totalmem, type } from 'node:os';

export const run = (command: string, ...args: string[]): string =>
  execFileSync(command, args, { encoding: 'utf8' }).trim();

const read = (path: string): string | null => {
  try {
    return readFileSync(path, 'utf8').trim();
  } catch {
    // Not every system has these files. The process may also have just ended.
    return null;
  }
};

export const machine = () => ({
  cpu: cpus()[0]?.model.trim() ?? 'unknown',
  cores: cpus().length,
  memoryGiB: Math.round(totalmem() / 1024 ** 3),
  system: `${type()} ${release()}`,
  governor: read('/sys/devices/system/cpu/cpu0/cpufreq/scaling_governor'),
  node: process.version,
  loadAtStart: loadavg()[0] ?? 0,
});

/** Everything this process started, however deep. */
function descendants(): number[] {
  const children = new Map<number, number[]>();
  for (const name of readdirSync('/proc')) {
    // The name in the second field may hold spaces and brackets, so read from the last bracket.
    const stat = /^\d+$/.test(name) ? read(`/proc/${name}/stat`) : null;
    const parent = Number(stat?.slice(stat.lastIndexOf(')') + 2).split(' ')[1]);
    if (stat) children.set(parent, [...(children.get(parent) ?? []), Number(name)]);
  }
  const all = children.get(process.pid) ?? [];
  for (const pid of all) all.push(...(children.get(pid) ?? []));
  return all;
}

/** Memory in use, with shared pages counted once. */
const memoryOf = (pids: number[]): number =>
  pids.reduce((sum, pid) => {
    const [, kib = '0'] = /^Pss:\s+(\d+)/m.exec(read(`/proc/${pid}/smaps_rollup`) ?? '') ?? [];
    return sum + Number(kib) * 1024;
  }, 0);

/** Highest memory of the started programs above where they began, looking every 25 ms. Linux only. */
export async function peakMemory(work: () => Promise<unknown>): Promise<number> {
  const before = memoryOf(descendants());
  let peak = before;
  const timer = setInterval(() => {
    peak = Math.max(peak, memoryOf(descendants()));
  }, 25);
  try {
    await work();
  } finally {
    clearInterval(timer);
  }
  return peak - before;
}

/** Runs a program with its output thrown away, and gives the time from start to exit. */
export async function timeProgram(command: string, args: string[]): Promise<number> {
  const start = performance.now();
  const child = spawn(command, args, { stdio: ['ignore', 'ignore', 'inherit'] });
  const code = await new Promise((resolve, reject) => {
    child.on('error', reject).on('close', resolve);
  });
  if (code !== 0) throw new Error(`${command} ended with ${String(code)}`);
  return performance.now() - start;
}
