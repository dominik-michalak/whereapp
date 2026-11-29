import type { DatabaseSync } from 'node:sqlite';
import type { ImageMime } from './imageInfo';

export interface BBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface ImageRecord {
  id: number;
  name: string;
  file: string;
  mime: ImageMime;
  width: number;
  height: number;
  bytes: number;
  sha256: string;
  source: string | null;
  createdAt: string;
}

export type Scene = ImageRecord;

export interface Character extends ImageRecord {
  hasAlpha: boolean;
}

export interface Appearance {
  id: number;
  sceneId: number;
  characterId: number;
  bbox: BBox;
}

export type NewImage = Omit<ImageRecord, 'id' | 'createdAt'>;

export interface Page {
  limit: number;
  offset: number;
}

const IMAGE_COLUMNS =
  'id, name, file, mime, width, height, bytes, sha256, source, created_at AS createdAt';

type Row = Record<string, unknown>;

const toCharacter = (row: Row): Character => {
  const { hasAlpha, ...rest } = row;
  return { ...(rest as unknown as ImageRecord), hasAlpha: hasAlpha === 1 };
};

const toAppearance = (row: Row): Appearance => ({
  id: row.id as number,
  sceneId: row.sceneId as number,
  characterId: row.characterId as number,
  bbox: {
    x: row.x as number,
    y: row.y as number,
    width: row.width as number,
    height: row.height as number,
  },
});

export function repository(db: DatabaseSync) {
  return {
    listScenes(page: Page): Scene[] {
      return db
        .prepare(`SELECT ${IMAGE_COLUMNS} FROM scenes ORDER BY id LIMIT ? OFFSET ?`)
        .all(page.limit, page.offset) as unknown as Scene[];
    },
    countScenes(): number {
      return (db.prepare('SELECT count(*) AS n FROM scenes').get() as { n: number }).n;
    },
    getScene(id: number): Scene | undefined {
      return db.prepare(`SELECT ${IMAGE_COLUMNS} FROM scenes WHERE id = ?`).get(id) as
        Scene | undefined;
    },
    listCharacters(page: Page): Character[] {
      return db
        .prepare(
          `SELECT ${IMAGE_COLUMNS}, has_alpha AS hasAlpha FROM characters ORDER BY id LIMIT ? OFFSET ?`,
        )
        .all(page.limit, page.offset)
        .map(toCharacter);
    },
    countCharacters(): number {
      return (db.prepare('SELECT count(*) AS n FROM characters').get() as { n: number }).n;
    },
    getCharacter(id: number): Character | undefined {
      const row = db
        .prepare(`SELECT ${IMAGE_COLUMNS}, has_alpha AS hasAlpha FROM characters WHERE id = ?`)
        .get(id);
      return row ? toCharacter(row) : undefined;
    },
    findBySha(table: 'scenes' | 'characters', sha256: string): number | undefined {
      const sql =
        table === 'scenes'
          ? 'SELECT id FROM scenes WHERE sha256 = ?'
          : 'SELECT id FROM characters WHERE sha256 = ?';
      return (db.prepare(sql).get(sha256) as { id: number } | undefined)?.id;
    },
    insertScene(s: NewImage): number {
      const r = db
        .prepare(
          `INSERT INTO scenes (name, file, mime, width, height, bytes, sha256, source)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(s.name, s.file, s.mime, s.width, s.height, s.bytes, s.sha256, s.source);
      return Number(r.lastInsertRowid);
    },
    insertCharacter(c: NewImage & { hasAlpha: boolean }): number {
      const r = db
        .prepare(
          `INSERT INTO characters (name, file, mime, width, height, bytes, sha256, has_alpha, source)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          c.name,
          c.file,
          c.mime,
          c.width,
          c.height,
          c.bytes,
          c.sha256,
          c.hasAlpha ? 1 : 0,
          c.source,
        );
      return Number(r.lastInsertRowid);
    },
    appearancesInScene(sceneId: number): Appearance[] {
      return db
        .prepare(
          `SELECT id, scene_id AS sceneId, character_id AS characterId, x, y, width, height
           FROM appearances WHERE scene_id = ? ORDER BY id`,
        )
        .all(sceneId)
        .map(toAppearance);
    },
    appearancesOfCharacter(characterId: number): Appearance[] {
      return db
        .prepare(
          `SELECT id, scene_id AS sceneId, character_id AS characterId, x, y, width, height
           FROM appearances WHERE character_id = ? ORDER BY id`,
        )
        .all(characterId)
        .map(toAppearance);
    },
    addAppearance(sceneId: number, characterId: number, b: BBox): number {
      const r = db
        .prepare(
          `INSERT INTO appearances (scene_id, character_id, x, y, width, height) VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .run(sceneId, characterId, b.x, b.y, b.width, b.height);
      return Number(r.lastInsertRowid);
    },
  };
}

export type Repository = ReturnType<typeof repository>;
