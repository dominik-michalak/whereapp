import { useEffect, useMemo, useState } from 'react';
import { CancelledError, CvWorker } from '../worker/client';

export type WorkerStatus =
  | { state: 'loading' }
  | { state: 'ready'; opencvVersion: string; initMs: number }
  | { state: 'error'; message: string };

export function useCvWorker(): { worker: CvWorker; status: WorkerStatus } {
  const worker = useMemo(() => new CvWorker(), []);
  const [status, setStatus] = useState<WorkerStatus>({ state: 'loading' });
  useEffect(() => {
    worker
      .init()
      .then((r) => setStatus({ state: 'ready', ...r }))
      .catch((e: Error) => {
        if (!(e instanceof CancelledError)) setStatus({ state: 'error', message: e.message });
      });
    return () => worker.terminate();
  }, [worker]);
  return { worker, status };
}
