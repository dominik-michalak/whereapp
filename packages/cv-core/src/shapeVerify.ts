import type { Mat } from '@techstark/opencv-js';
import { boundsOf } from './geometry';
import { withMats, type Track } from './mats';
import type { CV } from './opencv';
import type { SearchParams } from './defaults';
import type { Rect, ShapeTemplate, Transform } from './types';

export interface TemplateVariant {
  flipped: boolean;
  rotationDeg: number;
  gray: Mat;
  mask: Mat;
  silhouette: Mat;
}

export interface ColorMask {
  width: number;
  height: number;
  data: Uint8Array;
}

export interface ShapeHit {
  score: number;
  transform: Transform;
  cx: number;
  cy: number;
}

function rotationMatrix(
  cv: CV,
  track: Track,
  deg: number,
  c: [number, number],
  canvas: number,
): Mat {
  const rad = (deg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const C = canvas / 2;
  return track(
    cv.matFromArray(2, 3, cv.CV_64F, [
      cos,
      sin,
      C - cos * c[0] - sin * c[1],
      -sin,
      cos,
      C + sin * c[0] - cos * c[1],
    ]),
  );
}

export function buildVariants(
  cv: CV,
  track: Track,
  tpl: ShapeTemplate,
  params: SearchParams,
): TemplateVariant[] {
  const gray = track(new cv.Mat(tpl.height, tpl.width, cv.CV_8UC1));
  const mask = track(new cv.Mat(tpl.height, tpl.width, cv.CV_8UC1));
  const silhouette = track(new cv.Mat(tpl.fullHeight, tpl.width, cv.CV_8UC1));
  gray.data.set(tpl.gray);
  mask.data.set(tpl.mask);
  silhouette.data.set(tpl.silhouette);
  const canvas = Math.ceil(Math.hypot(tpl.width, tpl.height));
  const size = new cv.Size(canvas, canvas);
  const center: [number, number] = [tpl.width / 2, tpl.height / 2];
  const silCanvas =
    2 * Math.ceil(Math.hypot(tpl.width / 2, Math.max(center[1], tpl.fullHeight - center[1])));
  const silSize = new cv.Size(silCanvas, silCanvas);
  const flips = params.tryFlip ? [false, true] : [false];
  const variants: TemplateVariant[] = [];

  for (const flipped of flips) {
    let srcGray = gray;
    let srcMask = mask;
    let srcSil = silhouette;
    if (flipped) {
      srcGray = track(new cv.Mat());
      srcMask = track(new cv.Mat());
      srcSil = track(new cv.Mat());
      cv.flip(gray, srcGray, 1);
      cv.flip(mask, srcMask, 1);
      cv.flip(silhouette, srcSil, 1);
    }
    for (let deg = 0; deg < 360; deg += params.rotationStepDeg) {
      const M = rotationMatrix(cv, track, deg, center, canvas);
      const g = track(new cv.Mat());
      const m = track(new cv.Mat());
      cv.warpAffine(srcGray, g, M, size, cv.INTER_LINEAR, cv.BORDER_REPLICATE);
      cv.warpAffine(srcMask, m, M, size, cv.INTER_NEAREST, cv.BORDER_CONSTANT, new cv.Scalar(0));
      const sil = track(new cv.Mat());
      const silM = rotationMatrix(cv, track, deg, center, silCanvas);
      cv.warpAffine(
        srcSil,
        sil,
        silM,
        silSize,
        cv.INTER_NEAREST,
        cv.BORDER_CONSTANT,
        new cv.Scalar(0),
      );
      variants.push({ flipped, rotationDeg: deg, gray: g, mask: m, silhouette: sil });
    }
  }
  return variants;
}

export function edgeMap(cv: CV, track: Track, gray: Mat, params: SearchParams): Mat {
  const edges = track(new cv.Mat());
  cv.Canny(gray, edges, params.cannyLow, params.cannyHigh);
  if (params.edgeDilate > 0) {
    const k = 2 * params.edgeDilate + 1;
    const kernel = track(cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(k, k)));
    cv.dilate(edges, edges, kernel);
  }
  cv.GaussianBlur(edges, edges, new cv.Size(5, 5), 0);
  return edges;
}

type MinMax = { maxVal: number; maxLoc: { x: number; y: number } };
const minMaxLoc = (cv: CV, m: Mat) => (cv.minMaxLoc as unknown as (src: Mat) => MinMax)(m);

function matchOne(
  cv: CV,
  regionEdges: Mat,
  variant: TemplateVariant,
  pxScale: number,
  params: SearchParams,
): { score: number; cx: number; cy: number } | null {
  const side = Math.round(variant.gray.cols * pxScale);
  if (side < params.minTemplatePx || side > regionEdges.cols || side > regionEdges.rows)
    return null;
  return withMats((track) => {
    const size = new cv.Size(side, side);
    const interp = pxScale < 1 ? cv.INTER_AREA : cv.INTER_LINEAR;
    const g = track(new cv.Mat());
    const m = track(new cv.Mat());
    cv.resize(variant.gray, g, size, 0, 0, interp);
    cv.resize(variant.mask, m, size, 0, 0, cv.INTER_NEAREST);
    const k = 2 * params.edgeDilate + 3;
    const kernel = track(cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(k, k)));
    cv.dilate(m, m, kernel);
    const tplEdges = edgeMap(cv, track, g, params);
    const result = track(new cv.Mat());
    cv.matchTemplate(regionEdges, tplEdges, result, cv.TM_CCOEFF_NORMED, m);
    const r = result.data32F;
    for (let i = 0; i < r.length; i++) if (!Number.isFinite(r[i]!)) r[i] = -1;
    const { maxVal, maxLoc } = minMaxLoc(cv, result);
    return { score: maxVal, cx: maxLoc.x + side / 2, cy: maxLoc.y + side / 2 };
  });
}

const FIT_SAMPLES = 160;

export function silhouetteFit(
  cv: CV,
  colors: ColorMask,
  variant: TemplateVariant,
  pxScale: number,
  cx: number,
  cy: number,
): number {
  const side = Math.round(variant.silhouette.cols * pxScale);
  if (side < 2) return 0;
  return withMats((track) => {
    const sil = track(new cv.Mat());
    cv.resize(variant.silhouette, sil, new cv.Size(side, side), 0, 0, cv.INTER_NEAREST);
    const silData = sil.data;
    const x0 = Math.round(cx - side / 2);
    const y0 = Math.round(cy - side / 2);
    const reach = Math.round(side * 0.75);
    const xa = Math.max(0, Math.round(cx) - reach);
    const ya = Math.max(0, Math.round(cy) - reach);
    const xb = Math.min(colors.width, Math.round(cx) + reach);
    const yb = Math.min(colors.height, Math.round(cy) + reach);
    const step = Math.max(1, Math.floor((2 * reach) / FIT_SAMPLES));
    let inter = 0;
    let silCount = 0;
    let colorCount = 0;
    for (let y = ya; y < yb; y += step) {
      for (let x = xa; x < xb; x += step) {
        const coloured = colors.data[y * colors.width + x]! > 0;
        const sx = x - x0;
        const sy = y - y0;
        const inside = sx >= 0 && sy >= 0 && sx < side && sy < side && silData[sy * side + sx]! > 0;
        if (coloured) colorCount++;
        if (inside) silCount++;
        if (coloured && inside) inter++;
      }
    }
    if (inter === 0) return 0;
    const precision = inter / silCount;
    const recall = inter / colorCount;
    return (2 * precision * recall) / (precision + recall);
  });
}

function scaleSteps(
  center: number,
  factor: number,
  steps: number,
  min: number,
  max: number,
): number[] {
  if (steps <= 1) return [center];
  const out: number[] = [];
  for (let i = 0; i < steps; i++) {
    const t = -1 + (2 * i) / (steps - 1);
    out.push(Math.min(max, Math.max(min, center * factor ** t)));
  }
  return [...new Set(out)];
}

export function verifyShape(
  cv: CV,
  regionEdges: Mat,
  colors: ColorMask,
  variants: TemplateVariant[],
  scaleEstimates: number[],
  regionScale: number,
  params: SearchParams,
): ShapeHit | null {
  const { min, max } = params.scales;
  const centers: number[] = [];
  for (const estimate of scaleEstimates) {
    const s = Math.min(max, Math.max(min, estimate));
    if (centers.every((c) => Math.max(c, s) / Math.min(c, s) > params.scaleHypothesisGap)) {
      centers.push(s);
    }
  }
  const scales = [
    ...new Set(
      centers.flatMap((s0) =>
        scaleSteps(s0, params.scaleRefineFactor, params.scaleRefineSteps, min, max),
      ),
    ),
  ];
  const combined = (variant: TemplateVariant, pxScale: number) => {
    const hit = matchOne(cv, regionEdges, variant, pxScale, params);
    if (!hit || hit.score <= 0) return null;
    const fit = silhouetteFit(cv, colors, variant, pxScale, hit.cx, hit.cy);
    return { ...hit, score: Math.sqrt(hit.score * fit) };
  };
  const coarse = variants
    .map((variant) => {
      let score = 0;
      for (const s0 of centers)
        score = Math.max(score, combined(variant, s0 * regionScale)?.score ?? 0);
      return { variant, score };
    })
    .filter((v) => v.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, params.shapeRefineVariants);

  let best: ShapeHit | null = null;
  for (const { variant } of coarse) {
    for (const s of scales) {
      const hit = combined(variant, s * regionScale);
      if (hit && (!best || hit.score > best.score)) {
        best = {
          score: hit.score,
          cx: hit.cx,
          cy: hit.cy,
          transform: { scale: s, rotationDeg: variant.rotationDeg, flipped: variant.flipped },
        };
      }
    }
  }
  return best;
}

export function characterBounds(
  center: [number, number],
  transform: Transform,
  size: { width: number; height: number },
  rigidHeight: number,
): Rect {
  const rad = (transform.rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const cx = size.width / 2;
  const cy = rigidHeight / 2;
  const corners: Array<[number, number]> = [
    [0, 0],
    [size.width, 0],
    [0, size.height],
    [size.width, size.height],
  ];
  return boundsOf(
    corners.map(([x0, y]) => {
      const x = transform.flipped ? size.width - x0 : x0;
      const vx = x - cx;
      const vy = y - cy;
      return [
        center[0] + transform.scale * (cos * vx + sin * vy),
        center[1] + transform.scale * (-sin * vx + cos * vy),
      ];
    }),
  );
}
