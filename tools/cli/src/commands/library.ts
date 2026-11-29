import {
  addAppearance,
  DuplicateImageError,
  importFile,
  openLibrary,
  repository,
  resolveLibraryDir,
  schemaVersion,
  type ImageKind,
} from '@where/library';
import { intOption, userPath, UsageError } from '../args';

function parseBBox(value: string | undefined) {
  const parts = value?.split(',').map(Number);
  if (!parts || parts.length !== 4 || !parts.every(Number.isInteger)) {
    throw new UsageError('--bbox must be x,y,width,height (integers)');
  }
  const [x, y, width, height] = parts as [number, number, number, number];
  return { x, y, width, height };
}

export function migrateCommand(): void {
  const lib = openLibrary(resolveLibraryDir());
  console.log(`library.db at ${lib.dir} is at schema v${schemaVersion(lib.db)}`);
  lib.close();
}

export async function addCommand(
  kind: ImageKind,
  files: string[],
  opts: { name?: string; source?: string; scene?: string; bbox?: string },
): Promise<void> {
  if (files.length === 0) throw new UsageError(`add-${kind} needs at least one file`);
  if (opts.name && files.length > 1) throw new UsageError('--name only works with a single file');
  if (kind === 'character' && (opts.scene === undefined) !== (opts.bbox === undefined)) {
    throw new UsageError('--scene and --bbox go together');
  }
  const lib = openLibrary(resolveLibraryDir());
  try {
    for (const file of files) {
      try {
        const r = await importFile(lib, kind, userPath(file), {
          name: opts.name,
          source: opts.source,
        });
        const alpha =
          kind === 'character' ? (r.hasAlpha ? ', has alpha' : ', no alpha (GrabCut needed)') : '';
        console.log(`Added ${kind} #${r.id}: ${file} (${r.width}×${r.height}${alpha})`);
        if (kind === 'character' && opts.scene !== undefined) {
          const sceneId = intOption(opts.scene, 'scene', 0);
          addAppearance(lib, sceneId, r.id, parseBBox(opts.bbox));
          console.log(`  appears in scene #${sceneId} at ${opts.bbox}`);
        }
      } catch (err) {
        if (err instanceof DuplicateImageError) {
          console.warn(`Skipped ${file}: ${err.message}`);
          continue;
        }
        throw new Error(`${file}: ${err instanceof Error ? err.message : String(err)}`, {
          cause: err,
        });
      }
    }
  } finally {
    lib.close();
  }
}

export function appearanceCommand(opts: {
  scene?: string;
  character?: string;
  bbox?: string;
}): void {
  const sceneId = intOption(opts.scene, 'scene', 0);
  const characterId = intOption(opts.character, 'character', 0);
  if (!sceneId || !characterId)
    throw new UsageError('add-appearance needs --scene, --character and --bbox');
  const lib = openLibrary(resolveLibraryDir());
  try {
    const id = addAppearance(lib, sceneId, characterId, parseBBox(opts.bbox));
    console.log(`Added appearance #${id}`);
  } finally {
    lib.close();
  }
}

export function listCommand(): void {
  const lib = openLibrary(resolveLibraryDir());
  try {
    const repo = repository(lib.db);
    const page = { limit: 1_000_000, offset: 0 };
    console.log(`Library: ${lib.dir}\n\nScenes:`);
    for (const s of repo.listScenes(page)) {
      const chars = repo.appearancesInScene(s.id).map((a) => `#${a.characterId}`);
      console.log(
        `  #${s.id} ${s.name} ${s.width}×${s.height} ${s.mime}${chars.length ? ` — characters ${chars.join(', ')}` : ''}`,
      );
    }
    console.log('\nCharacters:');
    for (const c of repo.listCharacters(page)) {
      console.log(`  #${c.id} ${c.name} ${c.width}×${c.height}${c.hasAlpha ? ' alpha' : ''}`);
    }
  } finally {
    lib.close();
  }
}
