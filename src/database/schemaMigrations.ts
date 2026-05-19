/**
 * Versioned SQLite schema migrations.
 *
 * PRAGMA user_version is the source of truth for schema versioning. Keep each
 * migration idempotent so interrupted upgrades can safely retry on next start.
 */

import * as SQLite from 'expo-sqlite';

type MigrationDatabase = Pick<
  SQLite.SQLiteDatabase,
  'execAsync' | 'getAllAsync' | 'getFirstAsync'
>;

interface SchemaMigration {
  version: number;
  name: string;
  up: (database: MigrationDatabase) => Promise<void>;
}

interface ColumnDefinition {
  name: string;
  sql: string;
}

interface ColumnInfoRow {
  name: string;
}

interface UserVersionRow {
  user_version: number;
}

const LOG_PREFIX = '[DB:MIGRATION]';

export const CURRENT_SCHEMA_VERSION = 1;

const log = (msg: string, data?: unknown) => {
  console.log(`${LOG_PREFIX} ${msg}`, data ?? '');
};

const CURRENT_SONG_COLUMNS: ColumnDefinition[] = [
  {
    name: 'lyrics_align',
    sql: 'ALTER TABLE songs ADD COLUMN lyrics_align TEXT DEFAULT "left"',
  },
  {
    name: 'text_case',
    sql: 'ALTER TABLE songs ADD COLUMN text_case TEXT DEFAULT "normal"',
  },
  {
    name: 'audio_uri',
    sql: 'ALTER TABLE songs ADD COLUMN audio_uri TEXT',
  },
  {
    name: 'is_liked',
    sql: 'ALTER TABLE songs ADD COLUMN is_liked INTEGER DEFAULT 0',
  },
  {
    name: 'vocal_stem_uri',
    sql: 'ALTER TABLE songs ADD COLUMN vocal_stem_uri TEXT',
  },
  {
    name: 'instrumental_stem_uri',
    sql: 'ALTER TABLE songs ADD COLUMN instrumental_stem_uri TEXT',
  },
  {
    name: 'separation_status',
    sql: 'ALTER TABLE songs ADD COLUMN separation_status TEXT DEFAULT "none"',
  },
  {
    name: 'separation_progress',
    sql: 'ALTER TABLE songs ADD COLUMN separation_progress INTEGER DEFAULT 0',
  },
  {
    name: 'is_hidden',
    sql: 'ALTER TABLE songs ADD COLUMN is_hidden INTEGER DEFAULT 0',
  },
];

const getUserVersion = async (database: MigrationDatabase): Promise<number> => {
  const row = await database.getFirstAsync<UserVersionRow>('PRAGMA user_version');
  return row?.user_version ?? 0;
};

const setUserVersion = async (
  database: MigrationDatabase,
  version: number
): Promise<void> => {
  await database.execAsync(`PRAGMA user_version = ${version}`);
};

const getExistingColumns = async (
  database: MigrationDatabase,
  tableName: string
): Promise<Set<string>> => {
  const columns = await database.getAllAsync<ColumnInfoRow>(`PRAGMA table_info(${tableName})`);
  return new Set(columns.map(column => column.name));
};

export const ensureSongColumns = async (
  database: MigrationDatabase
): Promise<void> => {
  const existingColumns = await getExistingColumns(database, 'songs');

  for (const column of CURRENT_SONG_COLUMNS) {
    if (existingColumns.has(column.name)) {
      continue;
    }

    log(`Adding songs.${column.name}`);
    await database.execAsync(column.sql);
    existingColumns.add(column.name);
  }
};

export const schemaMigrations: SchemaMigration[] = [
  {
    version: 1,
    name: 'backfill-current-song-columns',
    up: ensureSongColumns,
  },
];

export const runSchemaMigrations = async (
  database: MigrationDatabase
): Promise<void> => {
  let currentVersion = await getUserVersion(database);

  if (currentVersion > CURRENT_SCHEMA_VERSION) {
    log(`Database schema version ${currentVersion} is newer than app version ${CURRENT_SCHEMA_VERSION}`);
    return;
  }

  for (const migration of schemaMigrations) {
    if (migration.version <= currentVersion) {
      continue;
    }

    log(`Applying v${migration.version}: ${migration.name}`);
    await database.execAsync('BEGIN TRANSACTION');

    try {
      await migration.up(database);
      await setUserVersion(database, migration.version);
      await database.execAsync('COMMIT');
      currentVersion = migration.version;
      log(`Applied v${migration.version}: ${migration.name}`);
    } catch (error) {
      try {
        await database.execAsync('ROLLBACK');
        log(`Rolled back v${migration.version}: ${migration.name}`, error);
      } catch (rollbackError) {
        log(`Rollback failed for v${migration.version}: ${migration.name}`, rollbackError);
      }

      throw error;
    }
  }
};
