import { useState } from 'react';
import type { Rect, RgbaImage } from '@where/cv-core/pure';
import type { LibraryState } from '../hooks/useLibrary';
import { RgbaPreview } from './RgbaPreview';
import { SceneCanvas } from './SceneCanvas';

export interface ReferenceState {
  name: string;
  bitmap: ImageBitmap;
  pixels: RgbaImage;
  segmented: RgbaImage | null;
  needsRect: boolean;
}

interface Props {
  reference: ReferenceState | null;
  library: LibraryState;
  disabled: boolean;
  onFile: (file: File) => void;
  onLibraryCharacter: (id: number) => void;
  onSegment: (rect: Rect) => Promise<{ image: RgbaImage; foregroundShare: number }>;
  onAccept: (segmented: RgbaImage) => void;
}

export function ReferenceInput({
  reference,
  library,
  disabled,
  onFile,
  onLibraryCharacter,
  onSegment,
  onAccept,
}: Props) {
  const [preview, setPreview] = useState<{ image: RgbaImage; foregroundShare: number } | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const segment = (rect: Rect) => {
    setBusy(true);
    setError(null);
    onSegment(rect)
      .then(setPreview)
      .catch((e: Error) => setError(e.message))
      .finally(() => setBusy(false));
  };

  return (
    <div className="reference-input">
      <label>
        Reference image (PNG with transparency works best)
        <input
          type="file"
          accept="image/png,image/jpeg"
          disabled={disabled}
          onChange={(e) => {
            const file = e.currentTarget.files?.[0];
            if (file) {
              setPreview(null);
              onFile(file);
            }
            e.currentTarget.value = '';
          }}
        />
      </label>
      {library.state === 'ready' && library.characters.length > 0 && (
        <label>
          …or a library character
          <select
            defaultValue=""
            disabled={disabled}
            onChange={(e) => {
              if (!e.currentTarget.value) return;
              setPreview(null);
              onLibraryCharacter(Number(e.currentTarget.value));
            }}
          >
            <option value="" disabled>
              Choose a character
            </option>
            {library.characters.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
                {c.hasAlpha ? '' : ' (no alpha)'}
              </option>
            ))}
          </select>
        </label>
      )}

      {reference && !reference.needsRect && (
        <figure className="reference-thumb">
          {reference.segmented ? (
            <RgbaPreview
              image={reference.segmented}
              label={`Segmented reference ${reference.name}`}
            />
          ) : (
            <SceneCanvas
              bitmap={reference.bitmap}
              ariaLabel={`Reference ${reference.name}`}
              className="reference-canvas"
            />
          )}
          <figcaption>{reference.name}</figcaption>
        </figure>
      )}

      {reference?.needsRect && (
        <div
          className="segmentation"
          role="group"
          aria-label="Separate the character from its background"
        >
          <p>This reference has no transparency. Drag a rectangle around the character.</p>
          <SceneCanvas
            bitmap={reference.bitmap}
            tool="rect"
            onRect={segment}
            ariaLabel="Reference: drag a rectangle around the character"
            className="reference-canvas"
          />
          {busy && <p>Separating character…</p>}
          {error && <p role="alert">{error}</p>}
          {preview && (
            <div className="segmentation-preview">
              <RgbaPreview image={preview.image} label="Segmentation preview" />
              <p>Foreground: {Math.round(preview.foregroundShare * 100)}% of the rectangle</p>
              <button type="button" onClick={() => onAccept(preview.image)}>
                Accept
              </button>
              <button type="button" onClick={() => setPreview(null)}>
                Redraw
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
