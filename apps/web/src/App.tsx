import { useCallback, useMemo, useRef, useState } from 'react';
import {
  colorFromRgb,
  DEFAULTS,
  parseColorWords,
  sampleColor,
  type ColorSpec,
  type Progress,
  type Rect,
  type RgbaImage,
  type SearchResult,
} from '@where/cv-core/pure';
import { fetchImageBlob, fetchScene, type CharacterItem } from './api/client';
import { ColorPicks, MAX_PICKS, type PickedColor } from './components/ColorPicks';
import { ColorWords } from './components/ColorWords';
import { ProgressBar } from './components/ProgressBar';
import { ReferenceInput, type ReferenceState } from './components/ReferenceInput';
import { ResultSummary } from './components/ResultSummary';
import { SceneCanvas, type Overlay, type SceneCanvasHandle } from './components/SceneCanvas';
import { ScenePicker } from './components/ScenePicker';
import { SearchPanel, type Mode } from './components/SearchPanel';
import { collectDebug, UnderTheHood, type DebugData } from './components/UnderTheHood';
import { useCvWorker } from './hooks/useCvWorker';
import { useLibrary } from './hooks/useLibrary';
import { cloneImage, decodeImage } from './lib/image';
import { CancelledError } from './worker/client';
import type { ModelSummary, Query } from './worker/protocol';

const MATCH_MARGIN = 1.5;
const MATCH_MAX_ZOOM = 4;

interface SceneState {
  name: string;
  bitmap: ImageBitmap;
  pixels: RgbaImage;
}

type SearchState =
  | { status: 'idle' }
  | { status: 'running'; progress: Progress }
  | { status: 'done'; result: SearchResult; model: ModelSummary }
  | { status: 'error'; message: string };

export function App() {
  const { worker, status: workerStatus } = useCvWorker();
  const library = useLibrary();
  const canvas = useRef<SceneCanvasHandle>(null);

  const [scene, setScene] = useState<SceneState | null>(null);
  const [mode, setMode] = useState<Mode>('reference');
  const [reference, setReference] = useState<ReferenceState | null>(null);
  const [picks, setPicks] = useState<PickedColor[]>([]);
  const [words, setWords] = useState('');
  const [search, setSearch] = useState<SearchState>({ status: 'idle' });
  const [debug, setDebug] = useState<DebugData>({});
  const [showCandidates, setShowCandidates] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const parsedWords = useMemo((): { colors: ColorSpec[] } | { error: string } | null => {
    if (!words.trim()) return null;
    try {
      return { colors: parseColorWords(words, DEFAULTS.deltaE) };
    } catch (e) {
      return { error: (e as Error).message };
    }
  }, [words]);

  const resetResult = () => {
    setSearch({ status: 'idle' });
    setDebug({});
  };

  const load = useCallback(async (task: () => Promise<void>) => {
    setLoadError(null);
    try {
      await task();
    } catch (e) {
      setLoadError((e as Error).message);
    }
  }, []);

  const setSceneFrom = (name: string, blob: Promise<Blob>) =>
    load(async () => {
      const img = await decodeImage(await blob);
      scene?.bitmap.close();
      setScene({ name, ...img });
      setPicks([]);
      resetResult();
    });

  const setReferenceFrom = (name: string, blob: Promise<Blob>) =>
    load(async () => {
      const img = await decodeImage(await blob);
      setReference({ name, ...img, segmented: null, needsRect: false });
      resetResult();
    });

  const query: Query | null = useMemo(() => {
    if (mode === 'reference' && reference && !reference.needsRect) {
      return { kind: 'reference', reference: reference.segmented ?? reference.pixels };
    }
    if (mode === 'pick' && picks.length > 0)
      return { kind: 'colors', colors: picks.map((p) => p.spec) };
    if (mode === 'words' && parsedWords && 'colors' in parsedWords)
      return { kind: 'colors', colors: parsedWords.colors };
    return null;
  }, [mode, reference, picks, parsedWords]);

  const run = async (q: Query) => {
    if (!scene) return;
    setDebug({});
    setShowCandidates(false);
    setSearch({ status: 'running', progress: { stage: 'prepare', fraction: 0 } });
    const toWorker: Query =
      q.kind === 'reference' ? { kind: 'reference', reference: cloneImage(q.reference) } : q;
    try {
      const outcome = await worker.search(cloneImage(scene.pixels), toWorker, {
        onProgress: (progress) => setSearch({ status: 'running', progress }),
        onDebug: (stage) => setDebug((d) => collectDebug(d, stage)),
      });
      if (outcome.kind === 'needs-segmentation') {
        setReference((r) => r && { ...r, needsRect: true });
        setSearch({ status: 'idle' });
        return;
      }
      setSearch({ status: 'done', result: outcome.result, model: outcome.model });
      if (outcome.result.match)
        canvas.current?.zoomTo(outcome.result.match.bbox, MATCH_MARGIN, MATCH_MAX_ZOOM);
    } catch (e) {
      if (e instanceof CancelledError) setSearch({ status: 'idle' });
      else setSearch({ status: 'error', message: (e as Error).message });
    }
  };

  const pickColor = ({ x, y }: { x: number; y: number }) => {
    if (!scene || picks.length >= MAX_PICKS) return;
    const rgb = sampleColor(scene.pixels, x, y);
    setPicks((p) => [...p, { rgb, spec: colorFromRgb(rgb, DEFAULTS.deltaE) }]);
  };

  const segment = (rect: Rect) => worker.segment(cloneImage(reference!.pixels), rect);

  const overlays: Overlay[] = useMemo(() => {
    const out: Overlay[] = [];
    if (showCandidates) {
      for (const v of debug.verified ?? []) {
        if (!v.accepted)
          out.push({
            rect: v.bbox,
            kind: 'rejected',
            label: `#${v.id} ${v.confidence.toFixed(2)}`,
          });
      }
    }
    if (search.status === 'done') {
      const { match, others, bestRejected } = search.result;
      for (const o of others) out.push({ rect: o.bbox, kind: 'other' });
      if (match)
        out.push({
          rect: match.bbox,
          kind: 'match',
          label: `${Math.round(match.confidence * 100)}%`,
        });
      else if (bestRejected && showCandidates)
        out.push({ rect: bestRejected.bbox, kind: 'rejected', label: 'best rejected' });
    }
    return out;
  }, [search, debug.verified, showCandidates]);

  const searching = search.status === 'running';
  const spotlight = search.status === 'done' ? (search.result.match?.bbox ?? null) : null;

  return (
    <div className="app">
      <header className="app-header">
        <h1>Where?</h1>
        <p className="status" data-testid="status-Worker">
          {workerStatus.state === 'loading' && 'Waking up the detector…'}
          {workerStatus.state === 'ready' &&
            `Detector ready (OpenCV ${workerStatus.opencvVersion}). Watching.`}
          {workerStatus.state === 'error' &&
            `The detector refused to start: ${workerStatus.message}`}
        </p>
      </header>

      <aside className="sidebar">
        <div className="greeting">
          <strong>Hello fellow human!</strong>
          <p>
            Someone is hiding in your picture. Show us the scene, tell us who, and we will point at
            them. Probably.
          </p>
        </div>

        <ScenePicker
          library={library}
          disabled={searching}
          onFile={(f) => setSceneFrom(f.name, Promise.resolve(f))}
          onLibraryScene={(id) =>
            load(async () => {
              const detail = await fetchScene(id);
              await setSceneFrom(detail.name, fetchImageBlob(detail.imageUrl));
            })
          }
        />

        <SearchPanel
          mode={mode}
          onMode={(m) => {
            setMode(m);
            resetResult();
          }}
          canSearch={!!scene && !!query && workerStatus.state === 'ready'}
          searching={searching}
          onFind={() => query && run(query)}
          onCancel={() => worker.cancel()}
        >
          {mode === 'reference' && (
            <ReferenceInput
              reference={reference}
              library={library}
              disabled={searching}
              onFile={(f) => setReferenceFrom(f.name, Promise.resolve(f))}
              onLibraryCharacter={(id) => {
                const c =
                  library.state === 'ready'
                    ? library.characters.find((x: CharacterItem) => x.id === id)
                    : undefined;
                if (c) setReferenceFrom(c.name, fetchImageBlob(c.imageUrl));
              }}
              onSegment={segment}
              onAccept={(segmented) => {
                const next = reference && { ...reference, segmented, needsRect: false };
                setReference(next);
                if (next) run({ kind: 'reference', reference: segmented });
              }}
            />
          )}
          {mode === 'pick' && (
            <ColorPicks
              picks={picks}
              onRemove={(i) => setPicks((p) => p.filter((_, j) => j !== i))}
              onClear={() => setPicks([])}
            />
          )}
          {mode === 'words' && (
            <ColorWords
              text={words}
              parsed={parsedWords}
              disabled={searching}
              onChange={setWords}
            />
          )}
        </SearchPanel>

        {loadError && (
          <p role="alert" className="error">
            {loadError}
          </p>
        )}
        {search.status === 'running' && <ProgressBar progress={search.progress} />}
        {search.status === 'error' && (
          <p role="alert" className="error">
            Search failed: {search.message}
          </p>
        )}
        {search.status === 'done' && <ResultSummary result={search.result} model={search.model} />}
        <p className="hint">
          Characters under {DEFAULTS.minCharacterPx} px are too small to accuse. Your images never
          leave this browser. We checked.
        </p>
      </aside>

      <main className="stage">
        <div className="stage-frame">
          {scene ? (
            <>
              <div className="stage-toolbar">
                <span>{scene.name}</span>
                <button type="button" onClick={() => canvas.current?.fit()}>
                  Show all
                </button>
                {spotlight && (
                  <button
                    type="button"
                    onClick={() => canvas.current?.zoomTo(spotlight, MATCH_MARGIN, MATCH_MAX_ZOOM)}
                  >
                    Zoom to suspect
                  </button>
                )}
              </div>
              <SceneCanvas
                ref={canvas}
                bitmap={scene.bitmap}
                overlays={overlays}
                spotlight={spotlight}
                tool={mode === 'pick' && !searching ? 'pick' : 'pan'}
                onPick={pickColor}
                className="scene-canvas"
                ariaLabel={`Scene ${scene.name}`}
              />
            </>
          ) : (
            <p className="empty">
              <strong>No scene yet.</strong>
              Upload one on the left. It stays on your computer: we do not trust servers either.
            </p>
          )}
        </div>
        <UnderTheHood
          debug={debug}
          model={search.status === 'done' ? search.model : null}
          timings={search.status === 'done' ? search.result.timingsMs : null}
          showCandidates={showCandidates}
          onShowCandidates={setShowCandidates}
        />
      </main>
    </div>
  );
}
