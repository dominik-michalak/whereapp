export type ImageMime = 'image/png' | 'image/jpeg';

export interface ImageInfo {
  mime: ImageMime;
  width: number;
  height: number;
  hasAlpha: boolean;
}

export class InvalidImageError extends Error {}

export const MAX_SIDE = 20000;
export const MAX_PIXELS = 100_000_000;

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function pngInfo(buf: Buffer): ImageInfo {
  if (buf.length < 33 || buf.toString('latin1', 12, 16) !== 'IHDR') {
    throw new InvalidImageError('PNG is missing its IHDR header');
  }
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  const colorType = buf[25]!;
  let hasAlpha = colorType === 4 || colorType === 6;
  for (let off = 8; !hasAlpha && off + 8 <= buf.length;) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('latin1', off + 4, off + 8);
    if (type === 'tRNS') hasAlpha = true;
    if (type === 'IDAT' || type === 'IEND') break;
    off += 12 + len;
  }
  return { mime: 'image/png', width, height, hasAlpha };
}

function jpegInfo(buf: Buffer): ImageInfo {
  let off = 2;
  while (off + 9 < buf.length) {
    if (buf[off] !== 0xff) throw new InvalidImageError('Corrupt JPEG marker stream');
    const marker = buf[off + 1]!;
    if (marker === 0xff) {
      off++;
      continue;
    }
    const len = buf.readUInt16BE(off + 2);
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return {
        mime: 'image/jpeg',
        height: buf.readUInt16BE(off + 5),
        width: buf.readUInt16BE(off + 7),
        hasAlpha: false,
      };
    }
    off += 2 + len;
  }
  throw new InvalidImageError('JPEG has no frame header');
}

export function probeImage(buf: Buffer): ImageInfo {
  let info: ImageInfo;
  if (buf.subarray(0, 8).equals(PNG_SIGNATURE)) info = pngInfo(buf);
  else if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) info = jpegInfo(buf);
  else throw new InvalidImageError('Not a PNG or JPEG file');

  const { width, height } = info;
  if (width < 1 || height < 1) throw new InvalidImageError('Image has zero size');
  if (width > MAX_SIDE || height > MAX_SIDE || width * height > MAX_PIXELS) {
    throw new InvalidImageError(`Image is too large (${width}×${height})`);
  }
  return info;
}

export function extensionFor(mime: ImageMime): string {
  return mime === 'image/png' ? '.png' : '.jpg';
}
