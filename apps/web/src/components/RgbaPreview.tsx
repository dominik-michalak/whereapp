import { useEffect, useRef } from 'react';
import type { RgbaImage } from '@where/cv-core/pure';

export function RgbaPreview({
  image,
  label,
  className,
}: {
  image: RgbaImage;
  label: string;
  className?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    canvas.width = image.width;
    canvas.height = image.height;
    canvas
      .getContext('2d')!
      .putImageData(
        new ImageData(new Uint8ClampedArray(image.data), image.width, image.height),
        0,
        0,
      );
  }, [image]);
  return <canvas ref={ref} className={className} role="img" aria-label={label} />;
}
