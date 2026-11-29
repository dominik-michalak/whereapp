export const MIGRATIONS: readonly string[] = [
  `
  CREATE TABLE scenes (
    id         INTEGER PRIMARY KEY,
    name       TEXT    NOT NULL CHECK (length(name) BETWEEN 1 AND 200),
    file       TEXT    NOT NULL UNIQUE,
    mime       TEXT    NOT NULL CHECK (mime IN ('image/png', 'image/jpeg')),
    width      INTEGER NOT NULL CHECK (width > 0),
    height     INTEGER NOT NULL CHECK (height > 0),
    bytes      INTEGER NOT NULL CHECK (bytes > 0),
    sha256     TEXT    NOT NULL UNIQUE,
    source     TEXT,
    created_at TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );

  CREATE TABLE characters (
    id         INTEGER PRIMARY KEY,
    name       TEXT    NOT NULL CHECK (length(name) BETWEEN 1 AND 200),
    file       TEXT    NOT NULL UNIQUE,
    mime       TEXT    NOT NULL CHECK (mime IN ('image/png', 'image/jpeg')),
    width      INTEGER NOT NULL CHECK (width > 0),
    height     INTEGER NOT NULL CHECK (height > 0),
    bytes      INTEGER NOT NULL CHECK (bytes > 0),
    sha256     TEXT    NOT NULL UNIQUE,
    has_alpha  INTEGER NOT NULL CHECK (has_alpha IN (0, 1)),
    source     TEXT,
    created_at TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );

  -- Known locations of a character in a scene (ground truth for golden tests / benchmark).
  CREATE TABLE appearances (
    id           INTEGER PRIMARY KEY,
    scene_id     INTEGER NOT NULL REFERENCES scenes (id) ON DELETE CASCADE,
    character_id INTEGER NOT NULL REFERENCES characters (id) ON DELETE CASCADE,
    x            INTEGER NOT NULL CHECK (x >= 0),
    y            INTEGER NOT NULL CHECK (y >= 0),
    width        INTEGER NOT NULL CHECK (width > 0),
    height       INTEGER NOT NULL CHECK (height > 0),
    UNIQUE (scene_id, character_id, x, y, width, height)
  );
  CREATE INDEX appearances_scene ON appearances (scene_id);
  CREATE INDEX appearances_character ON appearances (character_id);
  `,
];
