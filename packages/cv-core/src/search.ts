import type { Mat } from '@techstark/opencv-js';
import { findCandidates, type CandidateStep, type HeatScale } from './candidates';
import { colorScores } from './colorMatch';
import { binOf } from './histogram';
import { resolveParams, type SearchParams } from './defaults';
import { clipRect, growRect, iou, touchesBorder } from './geometry';
import { assertImage, rgbaToMat } from './image';
import { withMats, type Track } from './mats';
import type { CV } from './opencv';
import {
  buildVariants,
  characterBounds,
  edgeMap,
  verifyShape,
  type ColorMask,
  type TemplateVariant,
} from './shapeVerify';
import type {
  Candidate,
  CharacterModel,
  DebugStage,
  Match,
  Progress,
  Rect,
  RgbaImage,
  Scores,
  SearchResult,
  VerifiedCandidate,
} from './types';

export interface SearchOptions {
  params?: Partial<SearchParams>;
  onProgress?: (p: Progress) => void;
  onDebug?: (stage: DebugStage) => void;
}

interface Region {
  rect: Rect;
  scale: number;
  lab: Uint8Array;
  gray: Mat;
  width: number;
}

function loadRegion(
  cv: CV,
  track: Track,
  scene: Mat,
  candidate: Candidate,
  params: SearchParams,
): Region {
  const rect = clipRect(growRect(candidate.bbox, params.verifyPadding), scene.cols, scene.rows);
  const scale = Math.min(1, params.verifyMaxSide / Math.max(rect.width, rect.height));
  const roi = track(scene.roi(new cv.Rect(rect.x, rect.y, rect.width, rect.height)));
  const rgba = track(new cv.Mat());
  if (scale < 1) {
    const size = new cv.Size(
      Math.max(1, Math.round(rect.width * scale)),
      Math.max(1, Math.round(rect.height * scale)),
    );
    cv.resize(roi, rgba, size, 0, 0, cv.INTER_AREA);
  } else {
    roi.copyTo(rgba);
  }
  const rgb = track(new cv.Mat());
  const lab = track(new cv.Mat());
  const gray = track(new cv.Mat());
  cv.cvtColor(rgba, rgb, cv.COLOR_RGBA2RGB);
  cv.cvtColor(rgb, lab, cv.COLOR_RGB2Lab);
  cv.cvtColor(rgba, gray, cv.COLOR_RGBA2GRAY);
  return { rect, scale, lab: new Uint8Array(lab.data), gray, width: rgba.cols };
}

export function confidenceOf(
  scores: Scores,
  partial: boolean,
  grayscale: boolean,
  params: SearchParams,
): number {
  const w = grayscale ? params.grayscaleWeights : params.weights;
  const raw =
    scores.shape === null
      ? (w.color * scores.color + w.proportion * scores.proportion) / (w.color + w.proportion)
      : w.color * scores.color + w.proportion * scores.proportion + w.shape * scores.shape;
  return partial ? raw * params.partialPenalty : raw;
}

function regionColorMask(
  region: Region,
  step: CandidateStep,
  model: CharacterModel,
  pad: { left: number; top: number; right: number; bottom: number },
): ColorMask {
  const height = region.gray.rows;
  const cutoff = Math.max(1, step.threshold * 0.5);
  const width = region.width + pad.left + pad.right;
  const data = new Uint8Array(width * (height + pad.top + pad.bottom));
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < region.width; x++) {
      const i = (y * region.width + x) * 3;
      const bin = binOf(model.histogram, region.lab[i]!, region.lab[i + 1]!, region.lab[i + 2]!);
      if (step.lut[bin]! >= cutoff) data[(y + pad.top) * width + x + pad.left] = 1;
    }
  }
  return { width, height: height + pad.top + pad.bottom, data };
}

const MIN_TIGHT_SHARE = 0.25;
const MAX_BOX_ELONGATION = 1.5;

function tightenToColors(colors: ColorMask, box: Rect): Rect | null {
  const x0 = Math.max(0, Math.floor(box.x));
  const y0 = Math.max(0, Math.floor(box.y));
  const x1 = Math.min(colors.width, Math.ceil(box.x + box.width));
  const y1 = Math.min(colors.height, Math.ceil(box.y + box.height));
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -1;
  let maxY = -1;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      if (!colors.data[y * colors.width + x]) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < 0) return null;
  const tight = { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
  return tight.width * tight.height >= MIN_TIGHT_SHARE * box.width * box.height ? tight : null;
}

function shapeForRegion(
  cv: CV,
  region: Region,
  scene: Mat,
  candidate: Candidate,
  step: CandidateStep,
  model: CharacterModel,
  variants: TemplateVariant[],
  params: SearchParams,
): { shape: number; bbox: Rect | null; transform: Match['transform'] } {
  return withMats((track) => {
    const size = model.size!;
    const elongation = (w: number, h: number) => Math.max(w, h) / Math.max(1, Math.min(w, h));
    const plausibleBox =
      elongation(candidate.bbox.width, candidate.bbox.height) <=
      MAX_BOX_ELONGATION * elongation(size.width, size.height);
    const scaleEstimates = [
      Math.sqrt(candidate.area / (size.area * Math.max(0.1, step.heatShare))),
      ...(plausibleBox
        ? [Math.sqrt((candidate.bbox.width * candidate.bbox.height) / (size.width * size.height))]
        : []),
    ];
    const canvasSide = variants[0]!.gray.cols;
    const maxSide =
      canvasSide *
      Math.min(params.scales.max, Math.max(...scaleEstimates) * params.scaleRefineFactor) *
      region.scale;
    const margin = Math.ceil(maxSide / 2);
    const { rect } = region;
    const pad = {
      left: rect.x === 0 ? margin : 0,
      top: rect.y === 0 ? margin : 0,
      right: rect.x + rect.width >= scene.cols ? margin : 0,
      bottom: rect.y + rect.height >= scene.rows ? margin : 0,
    };
    let edges = edgeMap(cv, track, region.gray, params);
    if (pad.left || pad.top || pad.right || pad.bottom) {
      const padded = track(new cv.Mat());
      cv.copyMakeBorder(
        edges,
        padded,
        pad.top,
        pad.bottom,
        pad.left,
        pad.right,
        cv.BORDER_CONSTANT,
        new cv.Scalar(0),
      );
      edges = padded;
    }
    const colors = regionColorMask(region, step, model, pad);
    const hit = verifyShape(cv, edges, colors, variants, scaleEstimates, region.scale, params);
    if (!hit) return { shape: 0, bbox: null, transform: null };
    const center: [number, number] = [
      rect.x + (hit.cx - pad.left) / region.scale,
      rect.y + (hit.cy - pad.top) / region.scale,
    ];
    const projected = characterBounds(center, hit.transform, size, model.template!.height);
    const toRegion = (v: number, origin: number, offset: number) =>
      (v - origin) * region.scale + offset;
    const tight = tightenToColors(colors, {
      x: toRegion(projected.x, rect.x, pad.left),
      y: toRegion(projected.y, rect.y, pad.top),
      width: projected.width * region.scale,
      height: projected.height * region.scale,
    });
    return {
      shape: Math.max(0, hit.score),
      bbox: tight
        ? {
            x: rect.x + (tight.x - pad.left) / region.scale,
            y: rect.y + (tight.y - pad.top) / region.scale,
            width: tight.width / region.scale,
            height: tight.height / region.scale,
          }
        : projected,
      transform: hit.transform,
    };
  });
}

function verifyAll(
  cv: CV,
  track: Track,
  scene: Mat,
  model: CharacterModel,
  step: CandidateStep,
  params: SearchParams,
  onProgress?: (p: Progress) => void,
): VerifiedCandidate[] {
  const variants = model.template ? buildVariants(cv, track, model.template, params) : [];
  const total = step.candidates.length;
  const report = (done: number) =>
    onProgress?.({ stage: 'verify', fraction: 0.3 + (0.65 * done) / Math.max(1, total * 2) });

  const prelim = step.candidates.map((candidate, i) =>
    withMats((scope) => {
      const region = loadRegion(cv, scope, scene, candidate, params);
      const core = clipRect(
        {
          x: (candidate.bbox.x - region.rect.x) * region.scale,
          y: (candidate.bbox.y - region.rect.y) * region.scale,
          width: candidate.bbox.width * region.scale,
          height: candidate.bbox.height * region.scale,
        },
        region.width,
        region.gray.rows,
      );
      const scores = colorScores(
        region.lab,
        region.width,
        core,
        step.lut,
        step.threshold,
        model,
        params,
      );
      report(i + 1);
      return {
        candidate,
        ...scores,
        rank: confidenceOf({ ...scores, shape: null }, false, model.grayscale, params),
      };
    }),
  );

  const shapeIds = new Set(
    model.template
      ? prelim
          .filter((p) => p.proportion >= params.minProportionScore)
          .sort((a, b) => b.rank - a.rank)
          .slice(0, params.shapeCandidates)
          .map((p) => p.candidate.id)
      : [],
  );

  return prelim.map((p, i) => {
    const { candidate } = p;
    let bbox = candidate.bbox;
    let transform: Match['transform'] = null;
    let shape: number | null = null;
    if (model.template) {
      shape = 0;
      if (shapeIds.has(candidate.id)) {
        const hit = withMats((scope) =>
          shapeForRegion(
            cv,
            loadRegion(cv, scope, scene, candidate, params),
            scene,
            candidate,
            step,
            model,
            variants,
            params,
          ),
        );
        shape = hit.shape;
        if (hit.bbox) bbox = hit.bbox;
        transform = hit.transform;
      }
    }
    report(total + i + 1);

    const partial = touchesBorder(bbox, scene.cols, scene.rows);
    const scores: Scores = { color: p.color, proportion: p.proportion, shape };
    const confidence = confidenceOf(scores, partial, model.grayscale, params);

    let rejectReason: string | undefined;
    if (p.proportion < params.minProportionScore) rejectReason = 'palette proportions do not match';
    else if (model.template && !shapeIds.has(candidate.id))
      rejectReason = 'ranked below the shape-check limit';
    else if (confidence < params.acceptThreshold) rejectReason = 'confidence below threshold';

    return {
      id: candidate.id,
      bbox: clipRect(bbox, scene.cols, scene.rows),
      confidence,
      scores,
      transform,
      partial,
      accepted: rejectReason === undefined,
      ...(rejectReason ? { rejectReason } : {}),
    };
  });
}

function suppress(matches: VerifiedCandidate[], threshold: number): VerifiedCandidate[] {
  const kept: VerifiedCandidate[] = [];
  for (const m of [...matches].sort((a, b) => b.confidence - a.confidence)) {
    if (kept.every((k) => iou(k.bbox, m.bbox) <= threshold)) kept.push(m);
  }
  return kept;
}

function toMatch({ bbox, confidence, scores, transform, partial }: VerifiedCandidate): Match {
  return { bbox, confidence, scores, transform, partial };
}

export function searchScene(
  cv: CV,
  scene: RgbaImage,
  model: CharacterModel,
  options: SearchOptions = {},
): SearchResult {
  assertImage(scene, 'scene');
  const params = resolveParams(options.params);
  const { onProgress, onDebug } = options;
  const timingsMs: Record<string, number> = {};
  let t = performance.now();
  const lap = (name: string) => {
    const now = performance.now();
    timingsMs[name] = (timingsMs[name] ?? 0) + Math.round(now - t);
    t = now;
  };

  return withMats((track) => {
    onProgress?.({ stage: 'prepare', fraction: 0 });
    const sceneMat = rgbaToMat(cv, track, scene);
    const workScale = Math.min(1, params.sceneWorkWidth / scene.width);
    onDebug?.({
      stage: 'prepare',
      workWidth: Math.round(scene.width * workScale),
      workHeight: Math.round(scene.height * workScale),
      workScale,
      grayscale: model.grayscale,
    });
    lap('prepare');

    const pass = (heat: HeatScale, passParams: SearchParams) => {
      onProgress?.({ stage: 'candidates', fraction: 0.05 });
      const step = findCandidates(cv, track, sceneMat, model, passParams, heat, onDebug);
      lap('candidates');
      onProgress?.({ stage: 'verify', fraction: 0.3 });
      const verified = verifyAll(cv, track, sceneMat, model, step, passParams, onProgress);
      onDebug?.({ stage: 'verification', verified });
      lap('verify');
      return { step, verified };
    };

    let { step, verified } = pass('absolute', params);
    let acceptThreshold = params.acceptThreshold;
    const weakSignal = step.threshold <= params.otsuFloor;
    const secondLook =
      model.source === 'reference' && weakSignal && !verified.some((v) => v.accepted);
    if (secondLook) {
      acceptThreshold = Math.max(params.acceptThreshold, params.fallbackAcceptThreshold);
      ({ step, verified } = pass('relative', { ...params, acceptThreshold }));
    }

    const accepted = suppress(
      verified.filter((v) => v.accepted),
      params.nmsIoU,
    );
    const [best, ...rest] = accepted;
    const bestRejected = best
      ? null
      : ([...verified].sort((a, b) => b.confidence - a.confidence)[0] ?? null);
    const reference = best ?? bestRejected;
    const tooSmall = reference
      ? Math.min(reference.bbox.width, reference.bbox.height) < params.minCharacterPx
      : step.tinyBlobs > 0;

    onProgress?.({ stage: 'done', fraction: 1 });
    return {
      found: best !== undefined,
      match: best ? toMatch(best) : null,
      others: rest.map(toMatch),
      bestRejected,
      acceptThreshold,
      secondLook,
      tooSmall,
      grayscale: model.grayscale,
      timingsMs,
    };
  });
}
