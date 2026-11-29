import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import { extensionFor, probeImage } from './imageInfo';
import type { Library } from './db';
import { repository, type BBox } from './repository';

export type ImageKind = 'scene' | 'character';

export class DuplicateImageError extends Error {
  constructor(
    readonly kind: ImageKind,
    readonly existingId: number,
  ) {
    super(`This ${kind} is already in the library (id ${existingId})`);
  }
}

export interface ImportOptions {
  name?: string;
  source?: string;
}

export interface ImportResult {
  id: number;
  file: string;
  width: number;
  height: number;
  hasAlpha: boolean;
}

const FOLDERS: Record<ImageKind, string> = { scene: 'scenes', character: 'characters' };

export async function importImage(
  lib: Library,
  kind: ImageKind,
  bytes: Buffer,
  originalName: string,
  options: ImportOptions = {},
): Promise<ImportResult> {
  const info = probeImage(bytes);
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const repo = repository(lib.db);
  const table = kind === 'scene' ? 'scenes' : 'characters';
  const existing = repo.findBySha(table, sha256);
  if (existing !== undefined) throw new DuplicateImageError(kind, existing);

  const name = (options.name ?? basename(originalName, extname(originalName))).trim();
  if (name.length < 1 || name.length > 200) throw new Error('Name must be 1–200 characters');

  const file = join(FOLDERS[kind], `${sha256}${extensionFor(info.mime)}`);
  const abs = join(lib.dir, file);
  await mkdir(join(lib.dir, FOLDERS[kind]), { recursive: true });
  await writeFile(abs, bytes, { flag: 'wx' }).catch((err: NodeJS.ErrnoException) => {
    if (err.code !== 'EEXIST') throw err;
  });

  const record = {
    name,
    file,
    mime: info.mime,
    width: info.width,
    height: info.height,
    bytes: bytes.length,
    sha256,
    source: options.source ?? null,
  };
  try {
    const id =
      kind === 'scene'
        ? repo.insertScene(record)
        : repo.insertCharacter({ ...record, hasAlpha: info.hasAlpha });
    return { id, file, width: info.width, height: info.height, hasAlpha: info.hasAlpha };
  } catch (err) {
    await rm(abs, { force: true });
    throw err;
  }
}

export async function importFile(
  lib: Library,
  kind: ImageKind,
  path: string,
  options?: ImportOptions,
) {
  return importImage(lib, kind, await readFile(path), path, options);
}

export function addAppearance(
  lib: Library,
  sceneId: number,
  characterId: number,
  bbox: BBox,
): number {
  const repo = repository(lib.db);
  const scene = repo.getScene(sceneId);
  if (!scene) throw new Error(`Scene ${sceneId} does not exist`);
  if (!repo.getCharacter(characterId)) throw new Error(`Character ${characterId} does not exist`);
  const values = [bbox.x, bbox.y, bbox.width, bbox.height];
  if (
    !values.every(Number.isInteger) ||
    bbox.x < 0 ||
    bbox.y < 0 ||
    bbox.width < 1 ||
    bbox.height < 1
  ) {
    throw new Error('Bounding box must be non-negative integers with positive size');
  }
  if (bbox.x + bbox.width > scene.width || bbox.y + bbox.height > scene.height) {
    throw new Error(`Bounding box exceeds the scene (${scene.width}×${scene.height})`);
  }
  return repo.addAppearance(sceneId, characterId, bbox);
}
