import type { RgbaImage } from '@where/cv-core/pure';

export const MAX_PIXELS = 100_000_000;

export interface LoadedImage {
  bitmap: ImageBitmap;
  pixels: RgbaImage;
}

export async function decodeImage(blob: Blob): Promise<LoadedImage> {
  if (!/^image\/(png|jpeg)$/.test(blob.type))
    throw new Error('Only PNG and JPEG images are supported');
  const bitmap = await createImageBitmap(blob, {
    premultiplyAlpha: 'none',
    colorSpaceConversion: 'none',
  });
  if (bitmap.width * bitmap.height > MAX_PIXELS) {
    bitmap.close();
    throw new Error(`Image is too large (${bitmap.width}×${bitmap.height})`);
  }
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bitmap, 0, 0);
  const { data, width, height } = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
  return { bitmap, pixels: { width, height, data } };
}

export function toBitmap(img: RgbaImage): Promise<ImageBitmap> {
  return createImageBitmap(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height));
}

export function cloneImage(img: RgbaImage): RgbaImage {
  return { width: img.width, height: img.height, data: new Uint8ClampedArray(img.data) };
}
