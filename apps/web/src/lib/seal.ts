export interface SealShape {
  edge: string;
  spokes: string[];
  rings: number[];
  dots: [x: number, y: number, radius: number][];
}

const round = (value: number): number => Math.round(value * 100) / 100;
const point = (angle: number, radius: number): [number, number] => [
  round(Math.cos(angle) * radius),
  round(Math.sin(angle) * radius),
];

/** Turns bytes into an irregular wax edge and a symmetrical emblem. */
export function drawSeal(seed: Uint8Array): SealShape {
  const byte = (index: number): number => seed[index % seed.length] ?? 0;

  const lobes = 13;
  const outline = Array.from({ length: lobes }, (_, i) =>
    point((i / lobes) * 2 * Math.PI, 50 + (byte(i) / 255) * 7),
  );
  const at = (i: number): [number, number] => outline[(i + lobes) % lobes] ?? [0, 0];
  const curves = outline.map((_, i) => {
    const [before, from, to, after] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const a = [from[0] + (to[0] - before[0]) / 6, from[1] + (to[1] - before[1]) / 6];
    const b = [to[0] - (after[0] - from[0]) / 6, to[1] - (after[1] - from[1]) / 6];
    return `C${[...a, ...b, ...to].map(round).join(' ')}`;
  });

  const folds = 4 + (byte(13) % 5);
  const [inner, outer] = [6 + (byte(14) % 9), 22 + (byte(15) % 11)];
  const bend = ((byte(16) / 255) * 2 - 1) * (Math.PI / folds);
  const branch = 0.12 + (byte(17) / 255) * 0.24;
  const forked = byte(18) % 2 === 0;
  const spokes: string[] = [];
  const dots: SealShape['dots'] = [];
  for (let i = 0; i < folds; i++) {
    const angle = (i / folds) * 2 * Math.PI - Math.PI / 2;
    const [from, control, to] = [
      point(angle, inner),
      point(angle + bend, (inner + outer) / 2),
      point(angle, outer),
    ];
    spokes.push(`M${from.join(' ')}Q${control.join(' ')} ${to.join(' ')}`);
    if (forked) {
      const stem = point(angle, outer - 9);
      for (const side of [-1, 1]) {
        spokes.push(`M${stem.join(' ')}L${point(angle + side * branch, outer).join(' ')}`);
      }
    }
    const between = angle + Math.PI / folds;
    dots.push([...point(between, 15 + (byte(19) % 17)), 1.6 + (byte(20) % 3) * 0.7]);
    if (byte(21) % 2 === 0) dots.push([...point(between, 33), 1.3]);
  }
  const rings = byte(22) % 3 === 0 ? [] : [round(inner - 2)];
  return { edge: `M${at(0).join(' ')}${curves.join('')}Z`, spokes, rings, dots };
}

/** The mark used in the header and icon. */
export const BRAND_SEED = Uint8Array.from([
  40, 180, 90, 210, 60, 150, 230, 30, 120, 200, 70, 160, 110, 2, 3, 8, 128, 170, 0, 9, 1, 0, 1,
]);
