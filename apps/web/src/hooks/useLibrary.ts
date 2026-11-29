import { useEffect, useState } from 'react';
import { fetchCharacters, fetchScenes, type CharacterItem, type SceneItem } from '../api/client';

export type LibraryState =
  | { state: 'loading' }
  | { state: 'ready'; scenes: SceneItem[]; characters: CharacterItem[] }
  | { state: 'unavailable'; message: string };

export function useLibrary(): LibraryState {
  const [lib, setLib] = useState<LibraryState>({ state: 'loading' });
  useEffect(() => {
    const ctrl = new AbortController();
    Promise.all([fetchScenes(ctrl.signal), fetchCharacters(ctrl.signal)])
      .then(([s, c]) => setLib({ state: 'ready', scenes: s.items, characters: c.items }))
      .catch((e: Error) => {
        if (!ctrl.signal.aborted) setLib({ state: 'unavailable', message: e.message });
      });
    return () => ctrl.abort();
  }, []);
  return lib;
}
