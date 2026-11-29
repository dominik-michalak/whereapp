import { labFromCv8, type Lab } from './color/lab';
import { extractPalette } from './palette';
import { histogramFromColors, histogramOf, smooth } from './histogram';
import { alphaBounds, assertImage, cropRgba, rgbaToMat } from './image';
import { withMats } from './mats';
import type { CV } from './opencv';
import type { SearchParams } from './defaults';
import type { CharacterModel, ColorSpec, RgbaImage } from './types';

export class NeedsSegmentationError extends Error {
  constructor() {
    super('Reference has no usable transparency: draw a rectangle around the character');
  }
}

export function hasUsableAlpha(img: RgbaImage, params: SearchParams): boolean {
  let transparent = 0;
  const n = img.width * img.height;
  for (let p = 0; p < n; p++) if (img.data[p * 4 + 3]! < 128) transparent++;
  const share = transparent / n;
  return share >= params.alphaMinTransparent && share <= params.alphaMaxTransparent;
}

function chroma(lab: Lab): number {
  return Math.hypot(lab.a, lab.b);
}

export function buildReferenceModel(
  cv: CV,
  reference: RgbaImage,
  params: SearchParams,
): CharacterModel {
  assertImage(reference, 'reference');
  if (!hasUsableAlpha(reference, params)) throw new NeedsSegmentationError();
  const bounds = alphaBounds(reference)!;
  if (Math.min(bounds.width, bounds.height) < params.minCharacterPx) {
    throw new RangeError(`Character in the reference is smaller than ${params.minCharacterPx} px`);
  }
  const crop = cropRgba(reference, bounds);
  const n = crop.width * crop.height;

  return withMats((track) => {
    const rgba = rgbaToMat(cv, track, crop);
    const rgb = track(new cv.Mat());
    const lab = track(new cv.Mat());
    const gray = track(new cv.Mat());
    cv.cvtColor(rgba, rgb, cv.COLOR_RGBA2RGB);
    cv.cvtColor(rgb, lab, cv.COLOR_RGB2Lab);
    cv.cvtColor(rgba, gray, cv.COLOR_RGBA2GRAY);

    const labData = lab.data;
    const grayData = gray.data;
    const mask = new Uint8Array(n);
    const pixels: Lab[] = [];
    let chromaSum = 0;
    let graySum = 0;
    for (let p = 0; p < n; p++) {
      if (crop.data[p * 4 + 3]! < 128) continue;
      mask[p] = 1;
      const px = labFromCv8([labData[p * 3]!, labData[p * 3 + 1]!, labData[p * 3 + 2]!]);
      pixels.push(px);
      chromaSum += chroma(px);
      graySum += grayData[p]!;
    }
    const grayscale = chromaSum / pixels.length < params.grayscaleChroma;

    const palette = extractPalette(pixels, {
      k: params.paletteSize,
      seed: params.kmeansSeed,
      attempts: params.kmeansAttempts,
      maxIter: params.kmeansMaxIter,
      maxSamples: params.kmeansMaxSamples,
    });
    const [binsL, binsAB] = grayscale
      ? [params.grayHistBinsL, params.grayHistBinsAB]
      : [params.histBinsL, params.histBinsAB];
    const histogram = smooth(histogramOf(labData, binsL, binsAB, mask), params.deltaE);

    const rigidRows = Math.max(
      params.minTemplatePx,
      Math.round(crop.height * params.rigidPartFraction),
    );
    const tplLen = crop.width * Math.min(rigidRows, crop.height);
    const meanGray = Math.round(graySum / pixels.length);
    const tplGray = new Uint8Array(tplLen);
    const tplMask = new Uint8Array(tplLen);
    for (let p = 0; p < tplLen; p++) {
      tplMask[p] = mask[p] ? 255 : 0;
      tplGray[p] = mask[p] ? grayData[p]! : meanGray;
    }

    return {
      source: 'reference',
      palette,
      proportionsKnown: true,
      tolerance: params.deltaE,
      histogram,
      grayscale,
      size: { width: crop.width, height: crop.height, area: pixels.length },
      template: {
        width: crop.width,
        height: tplLen / crop.width,
        gray: tplGray,
        mask: tplMask,
        silhouette: Uint8Array.from(mask, (v) => (v ? 255 : 0)),
        fullHeight: crop.height,
      },
    };
  });
}

export function buildColorModel(colors: ColorSpec[], params: SearchParams): CharacterModel {
  if (colors.length < 1 || colors.length > 4) throw new RangeError('Pick between 1 and 4 colours');
  const grayscale = colors.every((c) => chroma(c.lab) < params.grayscaleChroma);
  const [binsL, binsAB] = grayscale
    ? [params.grayHistBinsL, params.grayHistBinsAB]
    : [params.histBinsL, params.histBinsAB];
  return {
    source: 'colors',
    palette: colors.map((c) => ({ lab: c.lab, share: 1 / colors.length })),
    proportionsKnown: false,
    tolerance: Math.max(...colors.map((c) => c.tolerance)),
    histogram: histogramFromColors(colors, binsL, binsAB),
    grayscale,
    size: null,
    template: null,
  };
}
