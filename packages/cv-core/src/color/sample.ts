import { rgbToLab, type Rgb } from './lab';
import type { ColorSpec, RgbaImage } from '../types';

export function sampleColor(image: RgbaImage, x: number, y: number, radius = 2): Rgb {
  let r = 0;
  let g = 0;
  let b = 0;
  let n = 0;
  const cx = Math.round(x);
  const cy = Math.round(y);
  for (let yy = Math.max(0, cy - radius); yy <= Math.min(image.height - 1, cy + radius); yy++) {
    for (let xx = Math.max(0, cx - radius); xx <= Math.min(image.width - 1, cx + radius); xx++) {
      const i = (yy * image.width + xx) * 4;
      r += image.data[i]!;
      g += image.data[i + 1]!;
      b += image.data[i + 2]!;
      n++;
    }
  }
  if (n === 0) throw new RangeError(`Point (${x}, ${y}) is outside the image`);
  return [Math.round(r / n), Math.round(g / n), Math.round(b / n)];
}

export function colorFromRgb(rgb: Rgb, tolerance: number): ColorSpec {
  return { lab: rgbToLab(rgb), tolerance, label: `rgb(${rgb.join(', ')})` };
}
