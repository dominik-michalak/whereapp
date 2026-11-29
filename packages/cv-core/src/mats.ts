export interface Deletable {
  delete(): void;
  isDeleted(): boolean;
}

export type Track = <T extends Deletable>(obj: T) => T;

let live = 0;

export function withMats<R>(fn: (track: Track) => R): R {
  const owned: Deletable[] = [];
  const track: Track = (obj) => {
    owned.push(obj);
    live++;
    return obj;
  };
  try {
    const result = fn(track);
    if (result instanceof Promise) {
      throw new Error('withMats() is synchronous; WASM objects must not cross an await');
    }
    return result;
  } finally {
    for (let i = owned.length - 1; i >= 0; i--) {
      const obj = owned[i]!;
      if (!obj.isDeleted()) obj.delete();
      live--;
    }
  }
}

export function liveTrackedCount(): number {
  return live;
}
