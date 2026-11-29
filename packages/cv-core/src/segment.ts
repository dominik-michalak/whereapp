import { assertImage, cropRgba, rgbaToMat } from './image';
import { withMats } from './mats';
import type { CV } from './opencv';
import type { SearchParams } from './defaults';
import type { Rect, RgbaImage } from './types';

export interface Segmentation {
  image: RgbaImage;
  foregroundShare: number;
}

export function segmentReference(
  cv: CV,
  img: RgbaImage,
  rect: Rect,
  params: SearchParams,
): Segmentation {
  assertImage(img, 'reference');
  const r = {
    x: Math.round(rect.x),
    y: Math.round(rect.y),
    width: Math.round(rect.width),
    height: Math.round(rect.height),
  };
  if (r.x < 0 || r.y < 0 || r.x + r.width > img.width || r.y + r.height > img.height) {
    throw new RangeError('Rectangle lies outside the reference image');
  }
  if (Math.min(r.width, r.height) < params.minCharacterPx) {
    throw new RangeError(`Rectangle must be at least ${params.minCharacterPx} px on each side`);
  }

  return withMats((track) => {
    const rgba = rgbaToMat(cv, track, img);
    const rgb = track(new cv.Mat());
    cv.cvtColor(rgba, rgb, cv.COLOR_RGBA2RGB);
    const mask = track(new cv.Mat());
    const bgd = track(new cv.Mat());
    const fgd = track(new cv.Mat());
    cv.grabCut(
      rgb,
      mask,
      new cv.Rect(r.x, r.y, r.width, r.height),
      bgd,
      fgd,
      params.grabCutIterations,
      cv.GC_INIT_WITH_RECT,
    );

    const out = cropRgba(img, r);
    let fg = 0;
    for (let y = 0; y < r.height; y++) {
      for (let x = 0; x < r.width; x++) {
        const m = mask.data[(r.y + y) * img.width + r.x + x]!;
        const isFg = m === cv.GC_FGD || m === cv.GC_PR_FGD;
        out.data[(y * r.width + x) * 4 + 3] = isFg ? 255 : 0;
        if (isFg) fg++;
      }
    }
    return { image: out, foregroundShare: fg / (r.width * r.height) };
  });
}
