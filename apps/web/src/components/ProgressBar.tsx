import type { Progress } from '@where/cv-core/pure';

const LABELS: Record<Progress['stage'], string> = {
  prepare: 'Sizing up the scene',
  candidates: 'Rounding up suspects',
  verify: 'Questioning suspects',
  done: 'Done',
};

export function ProgressBar({ progress }: { progress: Progress }) {
  const pct = Math.round(progress.fraction * 100);
  return (
    <div className="progress">
      <progress max={100} value={pct} aria-label={LABELS[progress.stage]} />
      <span className="progress-label">
        {LABELS[progress.stage]} ({pct}%)
      </span>
    </div>
  );
}
