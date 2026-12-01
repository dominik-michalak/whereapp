import { useEffect, useRef } from 'react';
import { DEFAULTS, type Match, type SearchResult } from '@where/cv-core/pure';
import type { ModelSummary } from '../worker/protocol';

const pct = (v: number) => `${Math.round(v * 100)}%`;

function Transform({ match }: { match: Match }) {
  if (!match.transform) return <p>Colour search: scale and rotation are not estimated.</p>;
  const t = match.transform;
  return (
    <dl className="transform">
      <dt>Scale</dt>
      <dd>{t.scale.toFixed(2)}×</dd>
      <dt>Rotation</dt>
      <dd>{t.rotationDeg}°</dd>
      <dt>Mirrored</dt>
      <dd>{t.flipped ? 'yes' : 'no'}</dd>
    </dl>
  );
}

export function ResultSummary({ result, model }: { result: SearchResult; model: ModelSummary }) {
  const { match } = result;
  const total = Object.values(result.timingsMs).reduce((a, b) => a + b, 0);
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    ref.current?.scrollIntoView({ block: 'nearest' });
  }, [result]);
  return (
    <section
      ref={ref}
      className="result"
      data-found={match !== null}
      aria-live="polite"
      aria-label="Phase 3 - The verdict"
    >
      <span className="verdict-mark" aria-hidden>
        {match ? '✓' : '?'}
      </span>
      {match ? (
        <>
          <div className="verdict-title">
            <h2>Gotcha.</h2>
            <p>{pct(match.confidence)} sure. We are never 100% sure.</p>
          </div>
          <p>
            Hiding at ({Math.round(match.bbox.x)}, {Math.round(match.bbox.y)}),{' '}
            {Math.round(match.bbox.width)}×{Math.round(match.bbox.height)} px
          </p>
          <Transform match={match} />
          {result.secondLook && (
            <p className="notice">
              Missed at first glance. Found on a second, closer look, so it had to clear a stricter{' '}
              {pct(result.acceptThreshold)} bar.
            </p>
          )}
          {match.partial && (
            <p className="notice">Half out of the picture. Sneaky. Confidence lowered.</p>
          )}
          {result.others.length > 0 && (
            <p className="notice">{result.others.length} more look suspiciously similar.</p>
          )}
        </>
      ) : (
        <>
          <div className="verdict-title">
            <h2>Nobody here.</h2>
            <p>…or they are very good at hiding.</p>
          </div>
          <p>
            {result.secondLook
              ? `First look: nothing passed the ${pct(DEFAULTS.acceptThreshold)} bar. Second, closer look at the faint traces: nothing passed the stricter ${pct(result.acceptThreshold)} bar either.`
              : `No suspect passed the ${pct(result.acceptThreshold)} bar.`}
            {result.bestRejected &&
              ` The closest one scored ${pct(result.bestRejected.confidence)} (see Under the hood).`}
          </p>
        </>
      )}
      {result.tooSmall && (
        <p className="notice">Under {DEFAULTS.minCharacterPx} px: too small to accuse.</p>
      )}
      {model.grayscale && (
        <p className="notice">No colours to go on: matched by brightness and edges.</p>
      )}
      <p className="hint">Took {total} ms.</p>
    </section>
  );
}
