import { labFromCv8, labToCv8, type Lab } from './color/lab';
import { bhattacharyya, binOf, histogramOf, smooth } from './histogram';
import { paletteShares } from './palette';
import type { SearchParams } from './defaults';
import type { CharacterModel, Rect } from './types';

export interface ColorScores {
  color: number;
  proportion: number;
}

const MIN_DISTINCTIVENESS = 0.05;

const MAX_PROPORTION_SAMPLES = 20000;

export function colorScores(
  lab: Uint8Array,
  regionWidth: number,
  core: Rect,
  lut: Uint8Array,
  threshold: number,
  model: CharacterModel,
  params: SearchParams,
): ColorScores {
  const bins = model.histogram;
  const cutoff = Math.max(1, threshold * 0.5);
  const heatLab: number[] = [];
  const allPixels: Lab[] = [];
  const total = core.width * core.height;
  const stride = Math.max(1, Math.floor(total / MAX_PROPORTION_SAMPLES));
  let p = 0;
  for (let y = core.y; y < core.y + core.height; y++) {
    for (let x = core.x; x < core.x + core.width; x++, p++) {
      const i = (y * regionWidth + x) * 3;
      const l = lab[i]!;
      const a = lab[i + 1]!;
      const b = lab[i + 2]!;
      if (lut[binOf(bins, l, a, b)]! >= cutoff) heatLab.push(l, a, b);
      if (p % stride === 0) allPixels.push(labFromCv8([l, a, b]));
    }
  }
  if (heatLab.length === 0) return { color: 0, proportion: 0 };

  const heatBytes = Uint8Array.from(heatLab);
  const color = bhattacharyya(
    model.histogram,
    smooth(histogramOf(heatBytes, bins.binsL, bins.binsAB), model.tolerance),
  );

  if (!model.proportionsKnown) {
    const heatPixels: Lab[] = [];
    for (let q = 0; q < heatBytes.length; q += 3 * stride) {
      heatPixels.push(labFromCv8([heatBytes[q]!, heatBytes[q + 1]!, heatBytes[q + 2]!]));
    }
    const { shares } = paletteShares(heatPixels, model.palette, model.tolerance);
    const present = shares.filter((s) => s >= params.minColorShare).length;
    return { color, proportion: present / model.palette.length };
  }

  const { shares } = paletteShares(allPixels, model.palette, model.tolerance);
  let hit = 0;
  let norm = 0;
  model.palette.forEach((entry, i) => {
    const weight = Math.max(MIN_DISTINCTIVENESS, lut[binOf(bins, ...labToCv8(entry.lab))]! / 255);
    hit += weight * Math.min(entry.share, shares[i]!);
    norm += weight * entry.share;
  });
  return { color, proportion: norm > 0 ? hit / norm : 0 };
}
