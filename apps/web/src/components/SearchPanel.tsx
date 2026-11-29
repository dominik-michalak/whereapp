import type { ReactNode } from 'react';

export type Mode = 'reference' | 'pick' | 'words';

const MODES: Array<{ id: Mode; label: string }> = [
  { id: 'reference', label: 'Reference image' },
  { id: 'pick', label: 'Pick colours' },
  { id: 'words', label: 'Colour words' },
];

interface Props {
  mode: Mode;
  onMode: (mode: Mode) => void;
  canSearch: boolean;
  searching: boolean;
  onFind: () => void;
  onCancel: () => void;
  children: ReactNode;
}

export function SearchPanel({
  mode,
  onMode,
  canSearch,
  searching,
  onFind,
  onCancel,
  children,
}: Props) {
  return (
    <section className="search-panel" aria-labelledby="phase-2">
      <div>
        <h2 className="phase-title" id="phase-2">
          Phase 2 - The suspect
        </h2>
        <p className="phase-note">Show us who we are after. Any way you like.</p>
      </div>
      <div role="tablist" aria-label="Search mode" className="mode-tabs">
        {MODES.map((m) => (
          <button
            key={m.id}
            type="button"
            role="tab"
            aria-selected={mode === m.id}
            disabled={searching}
            onClick={() => onMode(m.id)}
          >
            {m.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" className="mode-panel">
        {children}
      </div>
      {searching ? (
        <button type="button" className="cancel" onClick={onCancel}>
          Never mind
        </button>
      ) : (
        <button type="button" className="find" disabled={!canSearch} onClick={onFind}>
          Find it.
        </button>
      )}
    </section>
  );
}
