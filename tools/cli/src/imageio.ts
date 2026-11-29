import { readFile, writeFile } from 'node:fs/promises';
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';
import type { RgbaImage } from '@where/cv-core';

const MAX_DECODE_MEGAPIXELS = 100;

export function decodeImage(bytes: Buffer): RgbaImage {
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    const png = PNG.sync.read(bytes);
    return { width: png.width, height: png.height, data: new Uint8ClampedArray(png.data) };
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    const img = jpeg.decode(bytes, {
      useTArray: true,
      formatAsRGBA: true,
      maxResolutionInMP: MAX_DECODE_MEGAPIXELS,
    });
    return { width: img.width, height: img.height, data: new Uint8ClampedArray(img.data) };
  }
  throw new Error('Unsupported image format (expected PNG or JPEG)');
}

export async function readImage(path: string): Promise<RgbaImage> {
  return decodeImage(await readFile(path));
}

export function encodePng(img: RgbaImage): Buffer {
  const png = new PNG({ width: img.width, height: img.height });
  png.data = Buffer.from(img.data.buffer, img.data.byteOffset, img.data.byteLength);
  return PNG.sync.write(png);
}

export function encodeJpeg(img: RgbaImage, quality: number): Buffer {
  return jpeg.encode({ width: img.width, height: img.height, data: Buffer.from(img.data) }, quality)
    .data;
}

export async function writeImage(path: string, img: RgbaImage, quality = 90): Promise<void> {
  await writeFile(
    path,
    path.toLowerCase().endsWith('.png') ? encodePng(img) : encodeJpeg(img, quality),
  );
}
