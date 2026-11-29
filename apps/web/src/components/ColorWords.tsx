import { KNOWN_COLOR_WORDS, KNOWN_MODIFIERS, labToRgb, type ColorSpec } from '@where/cv-core/pure';

interface Props {
  text: string;
  parsed: { colors: ColorSpec[] } | { error: string } | null;
  disabled: boolean;
  onChange: (text: string) => void;
}

export function ColorWords({ text, parsed, disabled, onChange }: Props) {
  return (
    <div className="color-words">
      <label>
        Describe the colours (1–4, comma separated)
        <input
          type="text"
          value={text}
          disabled={disabled}
          placeholder="e.g. blue, dark red"
          maxLength={200}
          onChange={(e) => onChange(e.currentTarget.value)}
        />
      </label>
      {parsed && 'error' in parsed && (
        <p role="alert" className="error">
          {parsed.error}
        </p>
      )}
      {parsed && 'colors' in parsed && (
        <ul className="swatches">
          {parsed.colors.map((c, i) => (
            <li key={i}>
              <span
                className="swatch"
                style={{ background: `rgb(${labToRgb(c.lab).join(',')})` }}
                aria-hidden
              />
              <span>
                {c.label} (±{Math.round(c.tolerance)} ΔE)
              </span>
            </li>
          ))}
        </ul>
      )}
      <details className="hint">
        <summary>Known words</summary>
        <p>Colours: {KNOWN_COLOR_WORDS.join(', ')}</p>
        <p>Modifiers: {KNOWN_MODIFIERS.join(', ')}; suffixes “-ish”/“-y”</p>
      </details>
    </div>
  );
}
