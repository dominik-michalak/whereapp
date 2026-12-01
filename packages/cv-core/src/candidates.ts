import type { Mat } from '@techstark/opencv-js';
import { iou } from './geometry';
import { binOf, histogramOf, ratioLookup, relativeLookup, smooth } from './histogram';
import { matToRgba } from './image';
import type { CV } from './opencv';
import type { Track } from './mats';
import type { SearchParams } from './defaults';
import type { Candidate, CharacterModel, DebugStage } from './types';

export type HeatScale = 'absolute' | 'relative';

export interface CandidateStep {
  candidates: Candidate[];
  lut: Uint8Array;
  threshold: number;
  workScale: number;
  tinyBlobs: number;
  heatShare: number;
}

const STAT_LEFT = 0;
const STAT_TOP = 1;
const STAT_WIDTH = 2;
const STAT_HEIGHT = 3;
const STAT_AREA = 4;

function oddKernel(n: number): number {
  return Math.max(1, Math.round(n) | 1);
}

interface BlobLimits {
  minArea: number;
  maxArea: number;
  minSide: number;
  workScale: number;
}

function componentBlobs(
  cv: CV,
  track: Track,
  mask: Mat,
  heat: Mat,
  limits: BlobLimits,
  idOffset: number,
): { blobs: Candidate[]; tiny: number } {
  const labels = track(new cv.Mat());
  const stats = track(new cv.Mat());
  const centroids = track(new cv.Mat());
  const count = cv.connectedComponentsWithStats(mask, labels, stats, centroids, 8, cv.CV_32S);

  const heatSum = new Float64Array(count);
  const labelData = labels.data32S;
  const heatData = heat.data;
  for (let p = 0; p < labelData.length; p++) heatSum[labelData[p]!]! += heatData[p]!;

  const { workScale } = limits;
  const s = stats.data32S;
  const blobs: Candidate[] = [];
  let tiny = 0;
  for (let i = 1; i < count; i++) {
    const w = s[i * 5 + STAT_WIDTH]!;
    const h = s[i * 5 + STAT_HEIGHT]!;
    const area = s[i * 5 + STAT_AREA]!;
    if (Math.min(w, h) < limits.minSide) {
      tiny++;
      continue;
    }
    if (area < limits.minArea || area > limits.maxArea) continue;
    blobs.push({
      id: idOffset + i,
      bbox: {
        x: s[i * 5 + STAT_LEFT]! / workScale,
        y: s[i * 5 + STAT_TOP]! / workScale,
        width: w / workScale,
        height: h / workScale,
      },
      area: area / workScale ** 2,
      heat: heatSum[i]! / area / 255,
    });
  }
  return { blobs, tiny };
}

export function findCandidates(
  cv: CV,
  track: Track,
  sceneRgba: Mat,
  model: CharacterModel,
  params: SearchParams,
  heat: HeatScale,
  onDebug?: (stage: DebugStage) => void,
): CandidateStep {
  const workScale = Math.min(1, params.sceneWorkWidth / sceneRgba.cols);
  const small = track(new cv.Mat());
  if (workScale < 1) {
    const size = new cv.Size(
      Math.max(1, Math.round(sceneRgba.cols * workScale)),
      Math.max(1, Math.round(sceneRgba.rows * workScale)),
    );
    cv.resize(sceneRgba, small, size, 0, 0, cv.INTER_AREA);
  } else {
    sceneRgba.copyTo(small);
  }
  const rgb = track(new cv.Mat());
  const lab = track(new cv.Mat());
  cv.cvtColor(small, rgb, cv.COLOR_RGBA2RGB);
  cv.cvtColor(rgb, lab, cv.COLOR_RGB2Lab);

  const heatMat = track(new cv.Mat(lab.rows, lab.cols, cv.CV_8UC1));
  const labData = lab.data;
  const heatData = heatMat.data;
  const { binsL, binsAB } = model.histogram;
  const sceneHistogram = histogramOf(labData, binsL, binsAB);
  const lut =
    heat === 'absolute'
      ? ratioLookup(model.histogram, sceneHistogram, params.ratioScale)
      : relativeLookup(
          model.histogram,
          smooth(sceneHistogram, model.tolerance),
          params.ratioQuantile,
          params.ratioGain,
        );

  const bins = { binsL, binsAB };
  for (let p = 0, i = 0; p < heatData.length; p++, i += 3) {
    heatData[p] = lut[binOf(bins, labData[i]!, labData[i + 1]!, labData[i + 2]!)]!;
  }
  const blurred = track(new cv.Mat());
  const k = oddKernel(params.heatmapBlur);
  cv.GaussianBlur(heatMat, blurred, new cv.Size(k, k), 0);
  onDebug?.({ stage: 'heatmap', image: matToRgba(cv, blurred) });

  const binary = track(new cv.Mat());
  let threshold = cv.threshold(blurred, binary, 0, 255, cv.THRESH_BINARY | cv.THRESH_OTSU);
  if (threshold < params.otsuFloor) {
    threshold = params.otsuFloor;
    cv.threshold(blurred, binary, threshold, 255, cv.THRESH_BINARY);
  }

  const limits = {
    minArea: model.size ? 0.25 * model.size.area * (params.scales.min * workScale) ** 2 : 0,
    maxArea: 0.5 * lab.rows * lab.cols,
    minSide: params.minCharacterPx * workScale,
    workScale,
  };
  const kernels = [params.morphCloseKernel, params.morphCloseKernelLarge].filter((k) => k > 0);
  const blobs: Candidate[] = [];
  let tinyBlobs = 0;
  kernels.forEach((size, pass) => {
    const mask = track(new cv.Mat());
    const k = oddKernel(size);
    const kernel = track(cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(k, k)));
    cv.morphologyEx(binary, mask, cv.MORPH_CLOSE, kernel);
    if (pass === 0) onDebug?.({ stage: 'mask', image: matToRgba(cv, mask), threshold });
    const found = componentBlobs(cv, track, mask, blurred, limits, blobs.length);
    if (pass === 0) tinyBlobs = found.tiny;
    for (const blob of found.blobs) {
      if (blobs.every((b) => iou(b.bbox, blob.bbox) <= params.candidateDedupIoU)) blobs.push(blob);
    }
  });

  const colorScore = (c: Candidate) => c.heat * Math.sqrt(c.area);
  const candidates = blobs
    .sort((a, b) => colorScore(b) - colorScore(a))
    .slice(0, params.maxCandidates)
    .map((c, i) => ({ ...c, id: i + 1 }));
  onDebug?.({ stage: 'candidates', candidates });

  let heatShare = 0;
  model.histogram.counts.forEach((m, bin) => {
    if (lut[bin]! >= threshold) heatShare += m;
  });

  return { candidates, lut, threshold, workScale, tinyBlobs, heatShare };
}
