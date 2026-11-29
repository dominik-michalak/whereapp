export interface Health {
  status: 'ok';
  version: string;
}

export interface BBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface LibraryImage {
  id: number;
  name: string;
  mime: 'image/png' | 'image/jpeg';
  width: number;
  height: number;
  bytes: number;
  source: string | null;
  createdAt: string;
  imageUrl: string;
}

export type SceneItem = LibraryImage;

export interface CharacterItem extends LibraryImage {
  hasAlpha: boolean;
}

export interface SceneDetail extends SceneItem {
  appearances: Array<{ characterId: number; bbox: BBox }>;
}

export interface PageOf<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { message?: string } | null;
    throw new ApiError(res.status, body?.message ?? `API responded ${res.status}`);
  }
  return (await res.json()) as T;
}

export const fetchHealth = (signal?: AbortSignal) => getJson<Health>('/api/health', signal);

export const fetchScenes = (signal?: AbortSignal) =>
  getJson<PageOf<SceneItem>>('/api/scenes?limit=200', signal);

export const fetchScene = (id: number, signal?: AbortSignal) =>
  getJson<SceneDetail>(`/api/scenes/${id}`, signal);

export const fetchCharacters = (signal?: AbortSignal) =>
  getJson<PageOf<CharacterItem>>('/api/characters?limit=200', signal);

export async function fetchImageBlob(url: string, signal?: AbortSignal): Promise<Blob> {
  if (!url.startsWith('/api/')) throw new Error('Refusing to fetch a non-API image URL');
  const res = await fetch(url, { signal });
  if (!res.ok) throw new ApiError(res.status, `Image request failed (${res.status})`);
  return res.blob();
}
