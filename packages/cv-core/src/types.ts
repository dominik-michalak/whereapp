import type { Lab } from './color/lab';

export interface RgbaImage {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ColorSpec {
  lab: Lab;
  tolerance: number;
  label?: string;
}

export interface PaletteEntry {
  lab: Lab;
  share: number;
}

export interface LabHistogram {
  binsL: number;
  binsAB: number;
  counts: Float32Array;
}

export interface ShapeTemplate {
  width: number;
  height: number;
  gray: Uint8Array;
  mask: Uint8Array;
  silhouette: Uint8Array;
  fullHeight: number;
}

export interface CharacterModel {
  source: 'reference' | 'colors';
  palette: PaletteEntry[];
  proportionsKnown: boolean;
  tolerance: number;
  histogram: LabHistogram;
  grayscale: boolean;
  size: { width: number; height: number; area: number } | null;
  template: ShapeTemplate | null;
}

export interface Transform {
  scale: number;
  rotationDeg: number;
  flipped: boolean;
}

export interface Scores {
  color: number;
  proportion: number;
  shape: number | null;
}

export interface Match {
  bbox: Rect;
  confidence: number;
  scores: Scores;
  transform: Transform | null;
  partial: boolean;
}

export interface Candidate {
  id: number;
  bbox: Rect;
  area: number;
  heat: number;
}

export interface VerifiedCandidate extends Match {
  id: number;
  accepted: boolean;
  rejectReason?: string;
}

export type DebugStage =
  | {
      stage: 'prepare';
      workWidth: number;
      workHeight: number;
      workScale: number;
      grayscale: boolean;
    }
  | { stage: 'heatmap'; image: RgbaImage }
  | { stage: 'mask'; image: RgbaImage; threshold: number }
  | { stage: 'candidates'; candidates: Candidate[] }
  | { stage: 'verification'; verified: VerifiedCandidate[] };

export interface Progress {
  stage: 'prepare' | 'candidates' | 'verify' | 'done';
  fraction: number;
}

export interface SearchResult {
  found: boolean;
  match: Match | null;
  others: Match[];
  bestRejected: VerifiedCandidate | null;
  acceptThreshold: number;
  secondLook: boolean;
  tooSmall: boolean;
  grayscale: boolean;
  timingsMs: Record<string, number>;
}
