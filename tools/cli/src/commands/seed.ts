import {
  addAppearance,
  DuplicateImageError,
  importImage,
  openLibrary,
  repository,
  resolveLibraryDir,
  type Library,
} from '@where/library';
import { loadOpenCV, seededRandom } from '@where/cv-core';
import { encodeJpeg, encodePng } from '../imageio';
import { composite } from '../synth/draw';
import { makeScene, makeSprite, transformSprite } from '../synth/generate';

const SPRITES = [101, 202, 303];
const SCENES = 4;

async function importOrReuse(
  lib: Library,
  kind: 'scene' | 'character',
  bytes: Buffer,
  name: string,
): Promise<number> {
  try {
    return (await importImage(lib, kind, bytes, name, { name, source: 'synthetic seed' })).id;
  } catch (err) {
    if (err instanceof DuplicateImageError) return err.existingId;
    throw err;
  }
}

export async function seedCommand(): Promise<void> {
  const cv = await loadOpenCV();
  const lib = openLibrary(resolveLibraryDir());
  try {
    const characterIds: number[] = [];
    for (const [i, seed] of SPRITES.entries()) {
      characterIds.push(
        await importOrReuse(lib, 'character', encodePng(makeSprite(seed)), `Character ${i + 1}`),
      );
    }
    const repo = repository(lib.db);
    for (let s = 0; s < SCENES; s++) {
      const rand = seededRandom(1000 + s);
      const scene = makeScene(cv, 1000 + s, 1800, 1200, -1);
      const placed: Array<{
        characterIndex: number;
        bbox: { x: number; y: number; width: number; height: number };
      }> = [];
      for (const [ci, seed] of SPRITES.entries()) {
        if (ci !== s % SPRITES.length && rand() < 0.5) continue;
        const sprite = transformSprite(cv, makeSprite(seed), {
          scale: 0.5 + rand() * 1.2,
          rotationDeg: rand() < 0.5 ? 0 : Math.round(rand() * 360),
          flipped: rand() < 0.5,
        });
        const x = Math.floor(rand() * (scene.width - sprite.width));
        const y = Math.floor(rand() * (scene.height - sprite.height));
        composite(scene, sprite, x, y);
        placed.push({
          characterIndex: ci,
          bbox: { x, y, width: sprite.width, height: sprite.height },
        });
      }
      const sceneId = await importOrReuse(lib, 'scene', encodeJpeg(scene, 90), `Scene ${s + 1}`);
      const known = repo.appearancesInScene(sceneId);
      for (const p of placed) {
        const characterId = characterIds[p.characterIndex]!;
        if (!known.some((a) => a.characterId === characterId))
          addAppearance(lib, sceneId, characterId, p.bbox);
      }
    }
    console.log(`Seeded ${SPRITES.length} characters and ${SCENES} scenes into ${lib.dir}`);
  } finally {
    lib.close();
  }
}
