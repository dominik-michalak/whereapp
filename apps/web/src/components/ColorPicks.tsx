import type { ColorSpec, Rgb } from '@where/cv-core/pure';

export interface PickedColor {
  rgb: Rgb;
  spec: ColorSpec;
}

export const MAX_PICKS = 4;

export function ColorPicks({
  picks,
  onRemove,
  onClear,
}: {
  picks: PickedColor[];
  onRemove: (i: number) => void;
  onClear: () => void;
}) {
  return (
    <div className="color-picks">
      <p className="hint">
        Click the character in the scene to pick 1–{MAX_PICKS} of its colours ({picks.length}/
        {MAX_PICKS}).
      </p>
      <ul className="swatches">
        {picks.map((p, i) => (
          <li key={i}>
            <span
              className="swatch"
              style={{ background: `rgb(${p.rgb.join(',')})` }}
              aria-hidden
            />
            <span>{p.spec.label}</span>
            <button type="button" onClick={() => onRemove(i)} aria-label={`Remove colour ${i + 1}`}>
              ×
            </button>
          </li>
        ))}
      </ul>
      {picks.length > 0 && (
        <button type="button" onClick={onClear}>
          Clear colours
        </button>
      )}
    </div>
  );
}
