import { deltaE76, type Lab } from './color/lab';
import type { PaletteEntry } from './types';

export function seededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface KMeansOptions {
  k: number;
  seed: number;
  attempts: number;
  maxIter: number;
  maxSamples: number;
}

function subsample(pixels: Lab[], max: number): Lab[] {
  if (pixels.length <= max) return pixels;
  const step = pixels.length / max;
  return Array.from({ length: max }, (_, i) => pixels[Math.floor(i * step)]!);
}

function nearest(p: Lab, centers: Lab[]): { index: number; dist: number } {
  let index = 0;
  let dist = Infinity;
  for (let c = 0; c < centers.length; c++) {
    const d = deltaE76(p, centers[c]!);
    if (d < dist) {
      dist = d;
      index = c;
    }
  }
  return { index, dist };
}

function initCenters(points: Lab[], k: number, rand: () => number): Lab[] {
  const centers: Lab[] = [points[Math.floor(rand() * points.length)]!];
  const d2 = new Float64Array(points.length);
  while (centers.length < k) {
    let total = 0;
    for (let i = 0; i < points.length; i++) {
      const d = nearest(points[i]!, centers).dist;
      d2[i] = d * d;
      total += d2[i]!;
    }
    if (total === 0) break;
    let r = rand() * total;
    let chosen = points.length - 1;
    for (let i = 0; i < points.length; i++) {
      r -= d2[i]!;
      if (r <= 0) {
        chosen = i;
        break;
      }
    }
    centers.push(points[chosen]!);
  }
  return centers;
}

function lloyd(
  points: Lab[],
  centers: Lab[],
  maxIter: number,
): { centers: Lab[]; inertia: number } {
  let current = centers;
  let inertia = 0;
  for (let iter = 0; iter < maxIter; iter++) {
    const sums = current.map(() => ({ L: 0, a: 0, b: 0, n: 0 }));
    inertia = 0;
    for (const p of points) {
      const { index, dist } = nearest(p, current);
      const s = sums[index]!;
      s.L += p.L;
      s.a += p.a;
      s.b += p.b;
      s.n++;
      inertia += dist * dist;
    }
    const next = sums.map((s, i) =>
      s.n ? { L: s.L / s.n, a: s.a / s.n, b: s.b / s.n } : current[i]!,
    );
    const moved = next.reduce((m, c, i) => Math.max(m, deltaE76(c, current[i]!)), 0);
    current = next;
    if (moved < 0.1) break;
  }
  return { centers: current, inertia };
}

export function extractPalette(pixels: Lab[], opts: KMeansOptions): PaletteEntry[] {
  if (pixels.length === 0) throw new Error('Cannot extract a palette from zero pixels');
  const sample = subsample(pixels, opts.maxSamples);
  const rand = seededRandom(opts.seed);
  const k = Math.min(opts.k, sample.length);

  let best: { centers: Lab[]; inertia: number } | undefined;
  for (let a = 0; a < opts.attempts; a++) {
    const run = lloyd(sample, initCenters(sample, k, rand), opts.maxIter);
    if (!best || run.inertia < best.inertia) best = run;
  }

  const counts = new Array<number>(best!.centers.length).fill(0);
  for (const p of sample) counts[nearest(p, best!.centers).index]!++;
  return best!.centers
    .map((lab, i) => ({ lab, share: counts[i]! / sample.length }))
    .filter((e) => e.share > 0)
    .sort((x, y) => y.share - x.share);
}

export function paletteShares(
  pixels: Lab[],
  palette: PaletteEntry[],
  tolerance: number,
): {
  shares: number[];
  matched: number;
} {
  const centers = palette.map((p) => p.lab);
  const counts = new Array<number>(palette.length).fill(0);
  let matched = 0;
  for (const p of pixels) {
    const { index, dist } = nearest(p, centers);
    if (dist <= tolerance) {
      counts[index]!++;
      matched++;
    }
  }
  return {
    shares: counts.map((c) => (matched ? c / matched : 0)),
    matched: pixels.length ? matched / pixels.length : 0,
  };
}
