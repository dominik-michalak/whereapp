import { isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO_ROOT = fileURLToPath(new URL('../../../', import.meta.url));

export function resolveLibraryDir(env: NodeJS.ProcessEnv = process.env): string {
  return resolve(REPO_ROOT, env.LIBRARY_DIR ?? './library');
}

export function resolveInside(root: string, relPath: string): string {
  const full = resolve(root, relPath);
  const rel = relative(root, full);
  if (rel === '' || rel.startsWith('..') || isAbsolute(rel) || rel.split(sep).includes('..')) {
    throw new Error(`Path escapes the library: ${relPath}`);
  }
  return full;
}
