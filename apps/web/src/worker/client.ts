import type {
  DebugStage,
  Progress,
  Rect,
  RgbaImage,
  SearchParams,
  SearchResult,
} from '@where/cv-core/pure';
import type { ModelSummary, Query, WorkerRequest, WorkerResponse } from './protocol';

export type SearchOutcome =
  { kind: 'result'; result: SearchResult; model: ModelSummary } | { kind: 'needs-segmentation' };

export interface SearchCallbacks {
  onProgress?: (p: Progress) => void;
  onDebug?: (stage: DebugStage) => void;
}

interface Pending {
  resolve: (msg: WorkerResponse) => void;
  reject: (err: Error) => void;
  callbacks?: SearchCallbacks;
}

export class CancelledError extends Error {
  constructor() {
    super('Search cancelled');
  }
}

type Distribute<T> = T extends unknown ? Omit<T, 'id'> : never;

export class CvWorker {
  private worker: Worker | null = null;
  private nextId = 1;
  private pending = new Map<number, Pending>();

  private ensure(): Worker {
    if (this.worker) return this.worker;
    const worker = new Worker(new URL('./cv.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<WorkerResponse>) => this.dispatch(e.data);
    worker.onerror = (e) => this.failAll(new Error(e.message || 'Worker failed to load'));
    this.worker = worker;
    return worker;
  }

  private dispatch(msg: WorkerResponse): void {
    const p = this.pending.get(msg.id);
    if (!p) return;
    if (msg.type === 'progress') return p.callbacks?.onProgress?.(msg.progress);
    if (msg.type === 'debug') return p.callbacks?.onDebug?.(msg.stage);
    this.pending.delete(msg.id);
    if (msg.type === 'error') p.reject(new Error(msg.message));
    else p.resolve(msg);
  }

  private failAll(err: Error): void {
    for (const p of this.pending.values()) p.reject(err);
    this.pending.clear();
    this.worker?.terminate();
    this.worker = null;
  }

  private request(
    msg: Distribute<WorkerRequest>,
    callbacks?: SearchCallbacks,
  ): Promise<WorkerResponse> {
    const worker = this.ensure();
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, callbacks });
      worker.postMessage({ ...msg, id });
    });
  }

  async init(): Promise<{ opencvVersion: string; initMs: number }> {
    const res = await this.request({ type: 'init' });
    if (res.type !== 'ready') throw new Error(`Unexpected worker reply: ${res.type}`);
    return res;
  }

  async segment(
    image: RgbaImage,
    rect: Rect,
  ): Promise<{ image: RgbaImage; foregroundShare: number }> {
    const res = await this.request({ type: 'segment', image, rect });
    if (res.type !== 'segmented') throw new Error(`Unexpected worker reply: ${res.type}`);
    return res;
  }

  async search(
    scene: RgbaImage,
    query: Query,
    options: SearchCallbacks & { params?: Partial<SearchParams>; debug?: boolean } = {},
  ): Promise<SearchOutcome> {
    const { params, debug = true, ...callbacks } = options;
    const res = await this.request({ type: 'search', scene, query, params, debug }, callbacks);
    if (res.type === 'needs-segmentation') return { kind: 'needs-segmentation' };
    if (res.type !== 'result') throw new Error(`Unexpected worker reply: ${res.type}`);
    return { kind: 'result', result: res.result, model: res.model };
  }

  cancel(): void {
    this.failAll(new CancelledError());
  }

  terminate(): void {
    this.cancel();
  }
}
