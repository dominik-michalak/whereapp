export { openLibrary, migrate, schemaVersion, DB_FILE, type Library, type OpenOptions } from './db';
export { MIGRATIONS } from './migrations';
export { REPO_ROOT, resolveLibraryDir, resolveInside } from './paths';
export {
  probeImage,
  InvalidImageError,
  MAX_PIXELS,
  MAX_SIDE,
  type ImageInfo,
  type ImageMime,
} from './imageInfo';
export {
  repository,
  type Repository,
  type Scene,
  type Character,
  type Appearance,
  type BBox,
  type Page,
} from './repository';
export {
  importImage,
  importFile,
  addAppearance,
  DuplicateImageError,
  type ImageKind,
  type ImportOptions,
  type ImportResult,
} from './importer';
