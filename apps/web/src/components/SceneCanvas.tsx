import { useCallback, useEffect, useImperativeHandle, useRef, type Ref } from 'react';
import type { Rect } from '@where/cv-core/pure';

export type OverlayKind = 'match' | 'other' | 'candidate' | 'rejected' | 'selection';

export interface Overlay {
  rect: Rect;
  kind: OverlayKind;
  label?: string;
}

export type Tool = 'pan' | 'pick' | 'rect';

export interface SceneCanvasHandle {
  fit(): void;
  zoomTo(rect: Rect, margin?: number, maxScale?: number): void;
}

interface Props {
  bitmap: ImageBitmap | null;
  overlays?: Overlay[];
  spotlight?: Rect | null;
  tool?: Tool;
  onPick?: (point: { x: number; y: number }) => void;
  onRect?: (rect: Rect) => void;
  ref?: Ref<SceneCanvasHandle>;
  className?: string;
  ariaLabel: string;
}

interface View {
  scale: number;
  tx: number;
  ty: number;
}

const MIN_ZOOM = 0.02;
const MAX_ZOOM = 32;
const CLICK_SLOP = 4;

function overlayStyle(el: HTMLElement, kind: OverlayKind): string {
  const css = getComputedStyle(el).getPropertyValue(`--overlay-${kind}`).trim();
  return (
    css ||
    {
      match: '#3aae5b',
      other: '#139fdb',
      candidate: '#eef5f8',
      rejected: '#d4483b',
      selection: '#139fdb',
    }[kind]
  );
}

export function SceneCanvas({
  bitmap,
  overlays = [],
  spotlight = null,
  tool = 'pan',
  onPick,
  onRect,
  ref,
  className,
  ariaLabel,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const view = useRef<View>({ scale: 1, tx: 0, ty: 0 });
  const drag = useRef<{
    x: number;
    y: number;
    moved: boolean;
    start: { x: number; y: number };
    button: number;
  } | null>(null);
  const draft = useRef<Rect | null>(null);
  const frame = useRef(0);

  const toImage = useCallback((clientX: number, clientY: number) => {
    const box = canvasRef.current!.getBoundingClientRect();
    const v = view.current;
    return { x: (clientX - box.left - v.tx) / v.scale, y: (clientY - box.top - v.ty) / v.scale };
  }, []);

  const draw = useCallback(() => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const dpr = window.devicePixelRatio || 1;
      const ctx = canvas.getContext('2d')!;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (!bitmap) return;
      const v = view.current;
      ctx.setTransform(dpr * v.scale, 0, 0, dpr * v.scale, dpr * v.tx, dpr * v.ty);
      ctx.imageSmoothingEnabled = v.scale < 2;
      ctx.drawImage(bitmap, 0, 0);

      const lineWidth = 2 / v.scale;
      if (spotlight) {
        ctx.fillStyle =
          getComputedStyle(canvas).getPropertyValue('--overlay-dim').trim() || 'rgba(0, 0, 0, 0.6)';
        ctx.beginPath();
        ctx.rect(0, 0, bitmap.width, bitmap.height);
        ctx.rect(spotlight.x, spotlight.y, spotlight.width, spotlight.height);
        ctx.fill('evenodd');
      }
      const all = draft.current
        ? [...overlays, { rect: draft.current, kind: 'selection' as const }]
        : overlays;
      for (const o of all) {
        ctx.strokeStyle = overlayStyle(canvas, o.kind);
        ctx.lineWidth = o.kind === 'match' ? 2 * lineWidth : lineWidth;
        ctx.setLineDash(
          o.kind === 'match'
            ? [12 / v.scale, 7 / v.scale]
            : o.kind === 'candidate' || o.kind === 'rejected'
              ? [6 / v.scale, 4 / v.scale]
              : [],
        );
        ctx.strokeRect(o.rect.x, o.rect.y, o.rect.width, o.rect.height);
        if (o.label) {
          const style = getComputedStyle(canvas);
          const size = 13 / v.scale;
          const pad = 4 / v.scale;
          ctx.font = `bold ${size}px ${style.fontFamily}`;
          const colour = ctx.strokeStyle;
          ctx.setLineDash([]);
          ctx.fillStyle = style.getPropertyValue('--ink').trim() || '#000';
          ctx.fillRect(
            o.rect.x,
            o.rect.y - size - 2 * pad,
            ctx.measureText(o.label).width + 2 * pad,
            size + 2 * pad,
          );
          ctx.fillStyle = colour;
          ctx.fillText(o.label, o.rect.x + pad, o.rect.y - pad - size * 0.15);
        }
      }
    });
  }, [bitmap, overlays, spotlight]);

  const drawRef = useRef(draw);
  useEffect(() => {
    drawRef.current = draw;
  }, [draw]);

  const zoomTo = useCallback((rect: Rect, margin = 0.1, maxScale = MAX_ZOOM) => {
    const canvas = canvasRef.current;
    if (!canvas || rect.width <= 0 || rect.height <= 0) return;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    const mx = rect.width * margin;
    const my = rect.height * margin;
    const scale = Math.min(
      Math.min(MAX_ZOOM, maxScale),
      w / (rect.width + 2 * mx),
      h / (rect.height + 2 * my),
    );
    view.current = {
      scale,
      tx: w / 2 - (rect.x + rect.width / 2) * scale,
      ty: h / 2 - (rect.y + rect.height / 2) * scale,
    };
    drawRef.current();
  }, []);

  const fit = useCallback(() => {
    if (bitmap) zoomTo({ x: 0, y: 0, width: bitmap.width, height: bitmap.height }, 0);
  }, [bitmap, zoomTo]);

  useImperativeHandle(ref, () => ({ fit, zoomTo }), [fit, zoomTo]);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const observer = new ResizeObserver(() => {
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(canvas.clientWidth * dpr);
      canvas.height = Math.round(canvas.clientHeight * dpr);
      draw();
    });
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [draw]);

  useEffect(fit, [fit]);
  useEffect(draw, [draw]);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const onWheel = (e: WheelEvent) => {
      if (!bitmap) return;
      e.preventDefault();
      const box = canvas.getBoundingClientRect();
      const px = e.clientX - box.left;
      const py = e.clientY - box.top;
      const v = view.current;
      const scale = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, v.scale * Math.exp(-e.deltaY * 0.0015)));
      view.current = {
        scale,
        tx: px - ((px - v.tx) * scale) / v.scale,
        ty: py - ((py - v.ty) * scale) / v.scale,
      };
      draw();
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [bitmap, draw]);

  const clampToImage = (p: { x: number; y: number }) => ({
    x: Math.max(0, Math.min(bitmap!.width, p.x)),
    y: Math.max(0, Math.min(bitmap!.height, p.y)),
  });

  return (
    <canvas
      ref={canvasRef}
      className={className}
      aria-label={ariaLabel}
      role="img"
      data-tool={tool}
      onPointerDown={(e) => {
        if (!bitmap) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = {
          x: e.clientX,
          y: e.clientY,
          moved: false,
          start: toImage(e.clientX, e.clientY),
          button: e.button,
        };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > CLICK_SLOP) d.moved = true;
        if (tool === 'rect' && d.button === 0) {
          const a = clampToImage(d.start);
          const b = clampToImage(toImage(e.clientX, e.clientY));
          draft.current = {
            x: Math.min(a.x, b.x),
            y: Math.min(a.y, b.y),
            width: Math.abs(a.x - b.x),
            height: Math.abs(a.y - b.y),
          };
        } else {
          const v = view.current;
          view.current = { ...v, tx: v.tx + e.movementX, ty: v.ty + e.movementY };
        }
        draw();
      }}
      onPointerUp={(e) => {
        const d = drag.current;
        drag.current = null;
        if (!d || !bitmap) return;
        if (tool === 'rect' && draft.current) {
          const r = draft.current;
          draft.current = null;
          if (r.width >= 1 && r.height >= 1)
            onRect?.({
              x: Math.round(r.x),
              y: Math.round(r.y),
              width: Math.round(r.width),
              height: Math.round(r.height),
            });
          draw();
        } else if (tool === 'pick' && !d.moved) {
          const p = toImage(e.clientX, e.clientY);
          if (p.x >= 0 && p.y >= 0 && p.x < bitmap.width && p.y < bitmap.height)
            onPick?.({ x: Math.floor(p.x), y: Math.floor(p.y) });
        }
      }}
      onPointerCancel={() => {
        drag.current = null;
        draft.current = null;
        draw();
      }}
    />
  );
}
