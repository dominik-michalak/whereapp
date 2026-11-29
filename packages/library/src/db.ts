import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { MIGRATIONS } from './migrations';

export const DB_FILE = 'library.db';

export interface Library {
  dir: string;
  db: DatabaseSync;
  close(): void;
}

export function schemaVersion(db: DatabaseSync): number {
  return (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
}

export function migrate(db: DatabaseSync): number {
  const current = schemaVersion(db);
  if (current > MIGRATIONS.length) {
    throw new Error(`library.db schema v${current} is newer than this app (v${MIGRATIONS.length})`);
  }
  for (let v = current; v < MIGRATIONS.length; v++) {
    db.exec('BEGIN');
    try {
      db.exec(MIGRATIONS[v]!);
      db.exec(`PRAGMA user_version = ${v + 1}`);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }
  return MIGRATIONS.length - current;
}

export interface OpenOptions {
  readOnly?: boolean;
}

export function openLibrary(dir: string, options: OpenOptions = {}): Library {
  if (!options.readOnly) mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(join(dir, DB_FILE), { readOnly: options.readOnly ?? false });
  db.exec('PRAGMA foreign_keys = ON');
  if (!options.readOnly) {
    db.exec('PRAGMA journal_mode = WAL');
    migrate(db);
  } else if (schemaVersion(db) !== MIGRATIONS.length) {
    db.close();
    throw new Error('library.db is not migrated; run `npm run where -- migrate`');
  }
  return { dir, db, close: () => db.close() };
}
