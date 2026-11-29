import type { Mat } from '@techstark/opencv-js';
import type { CV } from './opencv';
import type { Track } from './mats';
import type { Rect, RgbaImage } from './types';

export function assertImage(img: RgbaImage, what: string): void {
  if (
    !Number.isInteger(img.width) ||
    !Number.isInteger(img.height) ||
    img.width < 1 ||
    img.height < 1
  ) {
    throw new RangeError(`${what}: invalid size ${img.width}×${img.height}`);
  }
  if (img.data.length !== img.width * img.height * 4) {
    throw new RangeError(`${what}: pixel buffer does not match ${img.width}×${img.height} RGBA`);
  }
}

export function rgbaToMat(cv: CV, track: Track, img: RgbaImage): Mat {
  const mat = track(new cv.Mat(img.height, img.width, cv.CV_8UC4));
  mat.data.set(img.data);
  return mat;
}

export function matToRgba(cv: CV, mat: Mat): RgbaImage {
  if (mat.type() !== cv.CV_8UC1 && mat.type() !== cv.CV_8UC3 && mat.type() !== cv.CV_8UC4) {
    throw new TypeError('matToRgba expects an 8-bit Mat');
  }
  const { rows, cols } = mat;
  const out = new Uint8ClampedArray(rows * cols * 4);
  const ch = mat.channels();
  const src = mat.data;
  for (let p = 0; p < rows * cols; p++) {
    const o = p * 4;
    if (ch === 1) {
      out[o] = out[o + 1] = out[o + 2] = src[p]!;
      out[o + 3] = 255;
    } else {
      out[o] = src[p * ch]!;
      out[o + 1] = src[p * ch + 1]!;
      out[o + 2] = src[p * ch + 2]!;
      out[o + 3] = ch === 4 ? src[p * ch + 3]! : 255;
    }
  }
  return { width: cols, height: rows, data: out };
}

export function cropRgba(img: RgbaImage, r: Rect): RgbaImage {
  const out = new Uint8ClampedArray(r.width * r.height * 4);
  for (let y = 0; y < r.height; y++) {
    const from = ((r.y + y) * img.width + r.x) * 4;
    out.set(img.data.subarray(from, from + r.width * 4), y * r.width * 4);
  }
  return { width: r.width, height: r.height, data: out };
}

export function alphaBounds(img: RgbaImage): Rect | null {
  let x0 = img.width;
  let y0 = img.height;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      if (img.data[(y * img.width + x) * 4 + 3]! >= 128) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  return x1 < 0 ? null : { x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 };
}
