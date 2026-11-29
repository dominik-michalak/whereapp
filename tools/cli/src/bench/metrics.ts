import type { BenchCase } from './dataset';

export interface CaseResult {
  id: string;
  positive: boolean;
  found: boolean;
  correct: boolean;
  iou: number;
  confidence: number | null;
  others: number;
  ms: number;
  scale: number | null;
  rotationDeg: number | null;
  flipped: boolean | null;
  brightness: number | null;
  occlusion: number | null;
  jpegQuality: number | null;
}

export const IOU_HIT = 0.5;

export function caseFields(c: BenchCase) {
  return {
    id: c.id,
    positive: c.truth !== null,
    scale: c.placement?.scale ?? null,
    rotationDeg: c.placement?.rotationDeg ?? null,
    flipped: c.placement?.flipped ?? null,
    brightness: c.distortions?.brightness ?? null,
    occlusion: c.distortions?.occlusion ?? null,
    jpegQuality: c.distortions?.jpegQuality ?? null,
  };
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

function percentile(xs: number[], p: number): number {
  if (xs.length === 0) return 0;
  const sorted = [...xs].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]!;
}

function bucket(rs: CaseResult[]) {
  return {
    cases: rs.length,
    top1Accuracy: mean(rs.map((r) => (r.correct ? 1 : 0))),
    meanIoU: mean(rs.map((r) => r.iou)),
  };
}

export function summarize(results: CaseResult[]) {
  const pos = results.filter((r) => r.positive);
  const neg = results.filter((r) => !r.positive);
  const by = (label: string, pred: (r: CaseResult) => boolean) =>
    [label, bucket(pos.filter(pred))] as const;
  return {
    cases: results.length,
    positives: pos.length,
    negatives: neg.length,
    top1Accuracy: mean(pos.map((r) => (r.correct ? 1 : 0))),
    meanIoU: mean(pos.map((r) => r.iou)),
    falsePositiveRate: mean(neg.map((r) => (r.found ? 1 : 0))),
    msMean: Math.round(mean(results.map((r) => r.ms))),
    msP95: Math.round(
      percentile(
        results.map((r) => r.ms),
        0.95,
      ),
    ),
    breakdown: Object.fromEntries([
      by('scale<0.5', (r) => r.scale! < 0.5),
      by('scale 0.5–1.5', (r) => r.scale! >= 0.5 && r.scale! <= 1.5),
      by('scale>1.5', (r) => r.scale! > 1.5),
      by('upright (±15°)', (r) => r.rotationDeg! <= 15 || r.rotationDeg! >= 345),
      by('rotated', (r) => r.rotationDeg! > 15 && r.rotationDeg! < 345),
      by('flipped', (r) => r.flipped === true),
      by('occluded', (r) => (r.occlusion ?? 0) > 0),
      by('jpeg', (r) => r.jpegQuality !== null),
      by('brightness ±10%+', (r) => Math.abs((r.brightness ?? 1) - 1) >= 0.1),
    ]),
  };
}

export type Summary = ReturnType<typeof summarize>;

const CSV_COLUMNS: Array<keyof CaseResult> = [
  'id',
  'positive',
  'found',
  'correct',
  'iou',
  'confidence',
  'others',
  'ms',
  'scale',
  'rotationDeg',
  'flipped',
  'brightness',
  'occlusion',
  'jpegQuality',
];

export function toCsv(results: CaseResult[]): string {
  const cell = (v: unknown) =>
    v === null ? '' : typeof v === 'number' ? String(Math.round(v * 1000) / 1000) : String(v);
  return (
    [
      CSV_COLUMNS.join(','),
      ...results.map((r) => CSV_COLUMNS.map((k) => cell(r[k])).join(',')),
    ].join('\n') + '\n'
  );
}
