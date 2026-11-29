import {
  alphaBounds,
  cropRgba,
  seededRandom,
  withMats,
  type CV,
  type Rect,
  type Rgb,
  type RgbaImage,
} from '@where/cv-core';
import { decodeImage, encodeJpeg } from '../imageio';
import { blank, composite, fillEllipse, fillPolygon, fillRect } from './draw';

type Rand = () => number;

const between = (rand: Rand, lo: number, hi: number) => lo + rand() * (hi - lo);
const pick = <T>(rand: Rand, items: readonly T[]): T => items[Math.floor(rand() * items.length)]!;

function hsv(h: number, s: number, v: number): Rgb {
  const f = (n: number) => {
    const k = (n + h / 60) % 6;
    return Math.round(255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))));
  };
  return [f(5), f(3), f(1)];
}

const randomColor = (rand: Rand): Rgb =>
  hsv(rand() * 360, between(rand, 0.5, 1), between(rand, 0.45, 1));

const OUTLINE: Rgb = [15, 15, 15];

export function makeSprite(seed: number, height = 120): RgbaImage {
  const rand = seededRandom(seed);
  const u = height / 120;
  const w = Math.round(70 * u);
  const img = blank(w, height);
  const [body, hat, legs] = [randomColor(rand), randomColor(rand), randomColor(rand)];
  const skin = pick(rand, [
    [240, 200, 170],
    [200, 150, 110],
    [140, 95, 60],
  ] as const satisfies readonly Rgb[]);
  const cx = w / 2;
  const o = Math.max(1, 2 * u);
  const parts: Array<(grow: number, colour: Rgb | null) => void> = [
    (g, c) => fillRect(img, cx - 16 * u - g, 80 * u - g, 12 * u + 2 * g, 38 * u + g, c ?? legs),
    (g, c) => fillRect(img, cx + 4 * u - g, 80 * u - g, 12 * u + 2 * g, 38 * u + g, c ?? legs),
    (g, c) => fillRect(img, cx - 32 * u - g, 48 * u - g, 64 * u + 2 * g, 10 * u + 2 * g, c ?? body),
    (g, c) => fillEllipse(img, cx, 64 * u, 20 * u + g, 24 * u + g, c ?? body),
    (g, c) => fillEllipse(img, cx, 30 * u, 15 * u + g, 15 * u + g, c ?? skin),
    (g, c) =>
      fillPolygon(
        img,
        [
          [cx - 18 * u - g, 22 * u + g],
          [cx + 18 * u + g, 22 * u + g],
          [cx + between(rand, -6, 6) * u, 2 * u - g],
        ],
        c ?? hat,
      ),
  ];
  for (const part of parts) {
    part(o, OUTLINE);
    part(0, null);
  }
  for (const ex of [-6, 6]) {
    fillEllipse(img, cx + ex * u, 30 * u, 3.5 * u, 3.5 * u, [250, 250, 250]);
    fillEllipse(img, cx + ex * u, 30 * u, 1.6 * u, 1.6 * u, OUTLINE);
  }
  return img;
}

export interface Placement {
  scale: number;
  rotationDeg: number;
  flipped: boolean;
}

export function transformSprite(cv: CV, sprite: RgbaImage, t: Placement): RgbaImage {
  return withMats((track) => {
    const src = track(new cv.Mat(sprite.height, sprite.width, cv.CV_8UC4));
    src.data.set(sprite.data);
    if (t.flipped) cv.flip(src, src, 1);
    const side = Math.ceil(Math.hypot(sprite.width, sprite.height) * t.scale) + 2;
    const M = track(
      cv.getRotationMatrix2D(
        new cv.Point(sprite.width / 2, sprite.height / 2),
        t.rotationDeg,
        t.scale,
      ),
    );
    M.data64F[2]! += side / 2 - sprite.width / 2;
    M.data64F[5]! += side / 2 - sprite.height / 2;
    const dst = track(new cv.Mat());
    cv.warpAffine(
      src,
      dst,
      M,
      new cv.Size(side, side),
      cv.INTER_LINEAR,
      cv.BORDER_CONSTANT,
      new cv.Scalar(0, 0, 0, 0),
    );
    const out: RgbaImage = { width: side, height: side, data: new Uint8ClampedArray(dst.data) };
    const bounds = alphaBounds(out);
    if (!bounds) throw new Error('Transformed sprite is empty');
    return cropRgba(out, bounds);
  });
}

export function makeScene(
  cv: CV,
  seed: number,
  width: number,
  height: number,
  avoidSeed: number,
): RgbaImage {
  const rand = seededRandom(seed * 7919 + 1);
  const top = randomColor(rand);
  const bottom = randomColor(rand);
  const img = blank(width, height);
  for (let y = 0; y < height; y++) {
    const t = y / (height - 1);
    const c: Rgb = [0, 1, 2].map((i) => top[i]! * (1 - t) + bottom[i]! * t) as unknown as Rgb;
    fillRect(img, 0, y, width, 1, c);
  }
  const area = (width * height) / 1e6;
  for (let i = 0; i < 160 * area; i++) {
    const c = randomColor(rand);
    const x = rand() * width;
    const y = rand() * height;
    const r = between(rand, 8, 70) * Math.sqrt(area);
    if (rand() < 0.5) fillEllipse(img, x, y, r, r * between(rand, 0.4, 1.6), c);
    else fillRect(img, x, y, r * 2, r * between(rand, 0.3, 1.5), c);
  }
  for (let i = 0; i < 10 * area; i++) {
    let s = Math.floor(rand() * 1e6);
    if (s === avoidSeed) s++;
    const sprite = transformSprite(cv, makeSprite(s), {
      scale: between(rand, 0.4, 1.6) * Math.sqrt(area),
      rotationDeg: rand() * 360,
      flipped: rand() < 0.5,
    });
    composite(
      img,
      sprite,
      Math.floor(rand() * (width - sprite.width)),
      Math.floor(rand() * (height - sprite.height)),
    );
  }
  return img;
}

export interface Distortions {
  brightness: number;
  occlusion: number;
  jpegQuality: number | null;
}

export interface SyntheticCase {
  scene: RgbaImage;
  reference: RgbaImage;
  truth: Rect;
  placement: Placement;
  distortions: Distortions;
}

export function makeCase(
  cv: CV,
  opts: {
    spriteSeed: number;
    sceneSeed: number;
    width: number;
    height: number;
    placement: Placement;
    distortions: Distortions;
  },
): SyntheticCase {
  const rand = seededRandom(opts.sceneSeed * 31 + opts.spriteSeed);
  const reference = makeSprite(opts.spriteSeed);
  const scene = makeScene(cv, opts.sceneSeed, opts.width, opts.height, opts.spriteSeed);
  const placed = transformSprite(cv, reference, opts.placement);
  const x = Math.floor(rand() * Math.max(1, opts.width - placed.width));
  const y = Math.floor(rand() * Math.max(1, opts.height - placed.height));
  composite(scene, placed, x, y);
  const truth = { x, y, width: placed.width, height: placed.height };

  const { occlusion, brightness, jpegQuality } = opts.distortions;
  if (occlusion > 0) {
    const fromLeft = rand() < 0.5;
    const w = truth.width * occlusion;
    fillRect(scene, fromLeft ? x : x + truth.width - w, y, w, truth.height, randomColor(rand));
  }
  if (brightness !== 1) {
    for (let i = 0; i < scene.data.length; i += 4) {
      for (let c = 0; c < 3; c++) scene.data[i + c] = scene.data[i + c]! * brightness;
    }
  }
  const finalScene = jpegQuality === null ? scene : decodeImage(encodeJpeg(scene, jpegQuality));
  return {
    scene: finalScene,
    reference,
    truth,
    placement: opts.placement,
    distortions: opts.distortions,
  };
}
