import { deltaE76, labFromCv8, type Lab } from './color/lab';
import type { ColorSpec, LabHistogram } from './types';

export function binOf(
  h: Pick<LabHistogram, 'binsL' | 'binsAB'>,
  l: number,
  a: number,
  b: number,
): number {
  const li = (l * h.binsL) >> 8;
  const ai = (a * h.binsAB) >> 8;
  const bi = (b * h.binsAB) >> 8;
  return (li * h.binsAB + ai) * h.binsAB + bi;
}

export function emptyHistogram(binsL: number, binsAB: number): LabHistogram {
  return { binsL, binsAB, counts: new Float32Array(binsL * binsAB * binsAB) };
}

export function normalize(h: LabHistogram): LabHistogram {
  let sum = 0;
  for (const v of h.counts) sum += v;
  if (sum > 0) for (let i = 0; i < h.counts.length; i++) h.counts[i]! /= sum;
  return h;
}

export function histogramOf(
  lab: Uint8Array,
  binsL: number,
  binsAB: number,
  mask?: Uint8Array,
): LabHistogram {
  const h = emptyHistogram(binsL, binsAB);
  for (let p = 0, i = 0; i < lab.length; p++, i += 3) {
    if (mask && !mask[p]) continue;
    h.counts[binOf(h, lab[i]!, lab[i + 1]!, lab[i + 2]!)]!++;
  }
  return normalize(h);
}

function binCenter(h: LabHistogram, li: number, ai: number, bi: number): Lab {
  const l8 = ((li + 0.5) * 256) / h.binsL;
  const a8 = ((ai + 0.5) * 256) / h.binsAB;
  const b8 = ((bi + 0.5) * 256) / h.binsAB;
  return labFromCv8([l8, a8, b8]);
}

export function smooth(h: LabHistogram, tolerance: number): LabHistogram {
  const radiusL = Math.min(h.binsL - 1, Math.round(tolerance / (100 / h.binsL)));
  const radiusAB = Math.min(h.binsAB - 1, Math.round(tolerance / (256 / h.binsAB)));
  const { binsL: nl, binsAB: nab } = h;
  const idx = (l: number, a: number, b: number) => (l * nab + a) * nab + b;
  let src = h.counts;
  const axes: Array<[number, number]> = [
    [radiusL, 0],
    [radiusAB, 1],
    [radiusAB, 2],
  ];
  for (const [r, axis] of axes) {
    if (r === 0) continue;
    const dst = new Float32Array(src.length);
    for (let l = 0; l < nl; l++)
      for (let a = 0; a < nab; a++)
        for (let b = 0; b < nab; b++) {
          const v = src[idx(l, a, b)]!;
          if (v === 0) continue;
          const pos = axis === 0 ? l : axis === 1 ? a : b;
          const size = axis === 0 ? nl : nab;
          const lo = Math.max(0, pos - r);
          const hi = Math.min(size - 1, pos + r);
          const share = v / (hi - lo + 1);
          for (let q = lo; q <= hi; q++) {
            const j = axis === 0 ? idx(q, a, b) : axis === 1 ? idx(l, q, b) : idx(l, a, q);
            dst[j]! += share;
          }
        }
    src = dst;
  }
  return normalize({ ...h, counts: src });
}

export function histogramFromColors(
  colors: ColorSpec[],
  binsL: number,
  binsAB: number,
): LabHistogram {
  const h = emptyHistogram(binsL, binsAB);
  const slack = 0.5 * Math.hypot(100 / binsL, 256 / binsAB, 256 / binsAB);
  for (const color of colors) {
    const bins: number[] = [];
    for (let l = 0; l < binsL; l++)
      for (let a = 0; a < binsAB; a++)
        for (let b = 0; b < binsAB; b++) {
          if (deltaE76(binCenter(h, l, a, b), color.lab) <= color.tolerance + slack) {
            bins.push((l * binsAB + a) * binsAB + b);
          }
        }
    for (const bin of bins) h.counts[bin]! += 1 / bins.length;
  }
  return normalize(h);
}

export function referenceRatio(model: LabHistogram, scene: LabHistogram, quantile: number): number {
  const bins: Array<{ ratio: number; mass: number }> = [];
  let total = 0;
  for (let i = 0; i < model.counts.length; i++) {
    const m = model.counts[i]!;
    const s = scene.counts[i]!;
    if (m === 0 || s === 0) continue;
    bins.push({ ratio: m / s, mass: m });
    total += m;
  }
  bins.sort((p, q) => q.ratio - p.ratio);
  let seen = 0;
  for (const bin of bins) {
    seen += bin.mass;
    if (seen >= quantile * total) return bin.ratio;
  }
  return 0;
}

export function ratioLookup(
  model: LabHistogram,
  scene: LabHistogram,
  ratioScale: number,
): Uint8Array {
  const lut = new Uint8Array(model.counts.length);
  for (let i = 0; i < lut.length; i++) {
    const m = model.counts[i]!;
    if (m === 0) continue;
    const s = scene.counts[i]!;
    lut[i] = Math.round(255 * Math.min(1, s > 0 ? (ratioScale * m) / s : 1));
  }
  return lut;
}

export function relativeLookup(
  model: LabHistogram,
  scene: LabHistogram,
  quantile: number,
  gain: number,
): Uint8Array {
  const reference = referenceRatio(model, scene, quantile);
  return ratioLookup(model, scene, reference > 0 ? gain / reference : 0);
}

export function bhattacharyya(p: LabHistogram, q: LabHistogram): number {
  let sum = 0;
  for (let i = 0; i < p.counts.length; i++) sum += Math.sqrt(p.counts[i]! * q.counts[i]!);
  return Math.min(1, sum);
}
