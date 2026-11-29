/// <reference lib="webworker" />
import {
  buildColorModel,
  buildReferenceModel,
  labToRgb,
  loadOpenCV,
  NeedsSegmentationError,
  opencvVersion,
  resolveParams,
  searchScene,
  segmentReference,
  type CharacterModel,
  type DebugStage,
  type RgbaImage,
} from '@where/cv-core';
import type { ModelSummary, WorkerRequest, WorkerResponse } from './protocol';

const scope = self as unknown as DedicatedWorkerGlobalScope;

function post(msg: WorkerResponse): void {
  const transfer: Transferable[] = [];
  const add = (img: RgbaImage) => transfer.push(img.data.buffer);
  if (msg.type === 'segmented') add(msg.image);
  if (msg.type === 'debug' && 'image' in msg.stage) add(msg.stage.image);
  scope.postMessage(msg, transfer);
}

function summarize(model: CharacterModel): ModelSummary {
  return {
    source: model.source,
    grayscale: model.grayscale,
    palette: model.palette.map((p) => ({ rgb: labToRgb(p.lab), share: p.share })),
  };
}

async function handle(req: WorkerRequest): Promise<void> {
  switch (req.type) {
    case 'init': {
      const started = performance.now();
      const cv = await loadOpenCV();
      post({
        type: 'ready',
        id: req.id,
        opencvVersion: opencvVersion(cv),
        initMs: Math.round(performance.now() - started),
      });
      return;
    }
    case 'segment': {
      const cv = await loadOpenCV();
      const seg = segmentReference(cv, req.image, req.rect, resolveParams());
      post({ type: 'segmented', id: req.id, ...seg });
      return;
    }
    case 'search': {
      const cv = await loadOpenCV();
      const params = resolveParams(req.params);
      let model: CharacterModel;
      try {
        model =
          req.query.kind === 'reference'
            ? buildReferenceModel(cv, req.query.reference, params)
            : buildColorModel(req.query.colors, params);
      } catch (err) {
        if (err instanceof NeedsSegmentationError) {
          post({ type: 'needs-segmentation', id: req.id });
          return;
        }
        throw err;
      }
      const result = searchScene(cv, req.scene, model, {
        params,
        onProgress: (progress) => post({ type: 'progress', id: req.id, progress }),
        onDebug: req.debug
          ? (stage: DebugStage) => post({ type: 'debug', id: req.id, stage })
          : undefined,
      });
      post({ type: 'result', id: req.id, result, model: summarize(model) });
      return;
    }
  }
}

scope.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const req = event.data;
  handle(req).catch((err: unknown) => {
    post({ type: 'error', id: req.id, message: err instanceof Error ? err.message : String(err) });
  });
};
