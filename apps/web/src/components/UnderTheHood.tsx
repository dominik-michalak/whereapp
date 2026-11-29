import type { Candidate, DebugStage, RgbaImage, VerifiedCandidate } from '@where/cv-core/pure';
import type { ModelSummary } from '../worker/protocol';
import { RgbaPreview } from './RgbaPreview';

export interface DebugData {
  prepare?: Extract<DebugStage, { stage: 'prepare' }>;
  heatmap?: RgbaImage;
  mask?: { image: RgbaImage; threshold: number };
  candidates?: Candidate[];
  verified?: VerifiedCandidate[];
}

export function collectDebug(data: DebugData, stage: DebugStage): DebugData {
  switch (stage.stage) {
    case 'prepare':
      return { ...data, prepare: stage };
    case 'heatmap':
      return { ...data, heatmap: stage.image };
    case 'mask':
      return { ...data, mask: { image: stage.image, threshold: stage.threshold } };
    case 'candidates':
      return { ...data, candidates: stage.candidates };
    case 'verification':
      return { ...data, verified: stage.verified };
  }
}

const fmt = (v: number | null) => (v === null ? '—' : v.toFixed(2));

interface Props {
  debug: DebugData;
  model: ModelSummary | null;
  timings: Record<string, number> | null;
  showCandidates: boolean;
  onShowCandidates: (show: boolean) => void;
}

export function UnderTheHood({ debug, model, timings, showCandidates, onShowCandidates }: Props) {
  const verified = [...(debug.verified ?? [])].sort((a, b) => b.confidence - a.confidence);
  return (
    <details className="under-the-hood">
      <summary>Under the hood (for skeptics)</summary>

      {model && (
        <section>
          <h3>1 · Character palette</h3>
          <ul className="swatches">
            {model.palette.map((p, i) => (
              <li key={i}>
                <span
                  className="swatch"
                  style={{ background: `rgb(${p.rgb.join(',')})` }}
                  aria-hidden
                />
                {model.source === 'reference' ? `${Math.round(p.share * 100)}%` : 'requested'}
              </li>
            ))}
          </ul>
        </section>
      )}

      {debug.prepare && (
        <p>
          Step 1 ran on a {debug.prepare.workWidth}×{debug.prepare.workHeight} copy (×
          {debug.prepare.workScale.toFixed(2)}).
        </p>
      )}
      <div className="debug-images">
        {debug.heatmap && (
          <figure>
            <RgbaPreview image={debug.heatmap} label="Back-projection heatmap" />
            <figcaption>2 · Back-projection heatmap</figcaption>
          </figure>
        )}
        {debug.mask && (
          <figure>
            <RgbaPreview image={debug.mask.image} label="Thresholded mask" />
            <figcaption>3 · Otsu threshold {Math.round(debug.mask.threshold)} + closing</figcaption>
          </figure>
        )}
      </div>

      {debug.candidates && (
        <section>
          <h3>4 · Candidates ({debug.candidates.length})</h3>
          <label>
            <input
              type="checkbox"
              checked={showCandidates}
              onChange={(e) => onShowCandidates(e.currentTarget.checked)}
            />
            Show candidates on the scene
          </label>
        </section>
      )}

      {verified.length > 0 && (
        <section>
          <h3>5 · Verification</h3>
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>S_color</th>
                <th>S_proportion</th>
                <th>S_shape</th>
                <th>Score</th>
                <th>Result</th>
              </tr>
            </thead>
            <tbody>
              {verified.map((v) => (
                <tr key={v.id} data-accepted={v.accepted}>
                  <td>{v.id}</td>
                  <td>{fmt(v.scores.color)}</td>
                  <td>{fmt(v.scores.proportion)}</td>
                  <td>{fmt(v.scores.shape)}</td>
                  <td>{fmt(v.confidence)}</td>
                  <td>{v.accepted ? 'accepted' : v.rejectReason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {timings && (
        <p className="hint">
          Timings:{' '}
          {Object.entries(timings)
            .map(([k, ms]) => `${k} ${ms} ms`)
            .join(' · ')}
        </p>
      )}
    </details>
  );
}
