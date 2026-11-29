import type {
  ColorSpec,
  DebugStage,
  Progress,
  Rect,
  Rgb,
  RgbaImage,
  SearchParams,
  SearchResult,
} from '@where/cv-core/pure';

export type Query =
  { kind: 'reference'; reference: RgbaImage } | { kind: 'colors'; colors: ColorSpec[] };

export interface ModelSummary {
  source: 'reference' | 'colors';
  grayscale: boolean;
  palette: Array<{ rgb: Rgb; share: number }>;
}

export type WorkerRequest =
  | { type: 'init'; id: number }
  | { type: 'segment'; id: number; image: RgbaImage; rect: Rect }
  | {
      type: 'search';
      id: number;
      scene: RgbaImage;
      query: Query;
      params?: Partial<SearchParams>;
      debug: boolean;
    };

export type WorkerResponse =
  | { type: 'ready'; id: number; opencvVersion: string; initMs: number }
  | { type: 'segmented'; id: number; image: RgbaImage; foregroundShare: number }
  | { type: 'progress'; id: number; progress: Progress }
  | { type: 'debug'; id: number; stage: DebugStage }
  | { type: 'result'; id: number; result: SearchResult; model: ModelSummary }
  | { type: 'needs-segmentation'; id: number }
  | { type: 'error'; id: number; message: string };
