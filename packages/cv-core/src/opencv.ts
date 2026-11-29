import cvModule from '@techstark/opencv-js';

export type CV = typeof cvModule;

let ready: Promise<CV> | undefined;

export function loadOpenCV(): Promise<CV> {
  ready ??= new Promise<CV>((resolve) => {
    const mod = cvModule as CV & { then?: (cb: (m: CV) => void) => void };
    if (typeof mod.then !== 'function') {
      resolve(mod);
      return;
    }
    mod.then((initialised) => {
      delete (initialised as { then?: unknown }).then;
      resolve(initialised);
    });
  });
  return ready;
}

export function opencvVersion(cv: CV): string {
  const line = cv
    .getBuildInformation()
    .split('\n')
    .find((l: string) => l.trim().startsWith('Version control'));
  return line?.split(':').slice(1).join(':').trim() ?? 'unknown';
}

export function wasmHeapBytes(cv: CV): number {
  return (cv as CV & { HEAP8: Int8Array }).HEAP8.buffer.byteLength;
}
