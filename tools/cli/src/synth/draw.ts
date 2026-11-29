import type { Rgb, RgbaImage } from '@where/cv-core';

export function blank(width: number, height: number, fill?: Rgb): RgbaImage {
  const data = new Uint8ClampedArray(width * height * 4);
  if (fill) {
    for (let p = 0; p < width * height; p++) data.set([fill[0], fill[1], fill[2], 255], p * 4);
  }
  return { width, height, data };
}

function put(img: RgbaImage, x: number, y: number, c: Rgb): void {
  if (x < 0 || y < 0 || x >= img.width || y >= img.height) return;
  img.data.set([c[0], c[1], c[2], 255], (y * img.width + x) * 4);
}

export function fillRect(img: RgbaImage, x: number, y: number, w: number, h: number, c: Rgb): void {
  for (let yy = Math.round(y); yy < Math.round(y + h); yy++)
    for (let xx = Math.round(x); xx < Math.round(x + w); xx++) put(img, xx, yy, c);
}

export function fillEllipse(
  img: RgbaImage,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  c: Rgb,
): void {
  for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++)
    for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
      const dx = (x - cx) / rx;
      const dy = (y - cy) / ry;
      if (dx * dx + dy * dy <= 1) put(img, x, y, c);
    }
}

export function fillPolygon(img: RgbaImage, pts: Array<[number, number]>, c: Rgb): void {
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  for (let y = Math.floor(Math.min(...ys)); y <= Math.ceil(Math.max(...ys)); y++)
    for (let x = Math.floor(Math.min(...xs)); x <= Math.ceil(Math.max(...xs)); x++) {
      let pos = 0;
      let neg = 0;
      for (let i = 0; i < pts.length; i++) {
        const [x0, y0] = pts[i]!;
        const [x1, y1] = pts[(i + 1) % pts.length]!;
        const cross = (x1 - x0) * (y - y0) - (y1 - y0) * (x - x0);
        if (cross > 0) pos++;
        else if (cross < 0) neg++;
      }
      if (pos === 0 || neg === 0) put(img, x, y, c);
    }
}

export function composite(dst: RgbaImage, src: RgbaImage, x: number, y: number): void {
  for (let sy = 0; sy < src.height; sy++) {
    const dy = y + sy;
    if (dy < 0 || dy >= dst.height) continue;
    for (let sx = 0; sx < src.width; sx++) {
      const dx = x + sx;
      if (dx < 0 || dx >= dst.width) continue;
      const s = (sy * src.width + sx) * 4;
      const a = src.data[s + 3]! / 255;
      if (a === 0) continue;
      const d = (dy * dst.width + dx) * 4;
      for (let ch = 0; ch < 3; ch++)
        dst.data[d + ch] = src.data[s + ch]! * a + dst.data[d + ch]! * (1 - a);
      dst.data[d + 3] = 255;
    }
  }
}
