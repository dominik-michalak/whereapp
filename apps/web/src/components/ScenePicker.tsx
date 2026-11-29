import type { LibraryState } from '../hooks/useLibrary';

interface Props {
  library: LibraryState;
  disabled: boolean;
  onFile: (file: File) => void;
  onLibraryScene: (id: number) => void;
}

export function ScenePicker({ library, disabled, onFile, onLibraryScene }: Props) {
  return (
    <fieldset className="scene-picker" disabled={disabled}>
      <legend>Phase 1 - The scene</legend>
      <label>
        Upload a scene (PNG or JPEG)
        <input
          type="file"
          accept="image/png,image/jpeg"
          onChange={(e) => {
            const file = e.currentTarget.files?.[0];
            if (file) onFile(file);
            e.currentTarget.value = '';
          }}
        />
      </label>
      {library.state === 'ready' && library.scenes.length > 0 && (
        <label>
          …or one we prepared earlier
          <select
            defaultValue=""
            onChange={(e) => e.currentTarget.value && onLibraryScene(Number(e.currentTarget.value))}
          >
            <option value="" disabled>
              Choose a scene
            </option>
            {library.scenes.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.width}×{s.height})
              </option>
            ))}
          </select>
        </label>
      )}
      {library.state === 'unavailable' && (
        <p className="hint">The library is not answering: {library.message}</p>
      )}
    </fieldset>
  );
}
