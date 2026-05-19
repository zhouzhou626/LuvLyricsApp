import {
  CURRENT_SCHEMA_VERSION,
  ensureSongColumns,
  runSchemaMigrations,
} from './schemaMigrations';

interface ColumnInfoRow {
  name: string;
}

interface UserVersionRow {
  user_version: number;
}

class FakeMigrationDatabase {
  columns: Set<string>;
  userVersion: number;
  execCalls: string[] = [];
  failOnSql: string | null = null;

  constructor(columns: string[], userVersion = 0) {
    this.columns = new Set(columns);
    this.userVersion = userVersion;
  }

  async getAllAsync<T>(sql: string): Promise<T[]> {
    if (sql !== 'PRAGMA table_info(songs)') {
      throw new Error(`Unexpected getAllAsync SQL: ${sql}`);
    }

    return Array.from(this.columns).map(name => ({ name } as ColumnInfoRow)) as T[];
  }

  async getFirstAsync<T>(sql: string): Promise<T | null> {
    if (sql !== 'PRAGMA user_version') {
      throw new Error(`Unexpected getFirstAsync SQL: ${sql}`);
    }

    return { user_version: this.userVersion } as UserVersionRow as T;
  }

  async execAsync(sql: string): Promise<void> {
    this.execCalls.push(sql);

    if (this.failOnSql && sql.includes(this.failOnSql)) {
      throw new Error(`Injected failure for ${this.failOnSql}`);
    }

    const versionMatch = sql.match(/^PRAGMA user_version = (\d+)$/);
    if (versionMatch) {
      this.userVersion = Number(versionMatch[1]);
      return;
    }

    const addColumnMatch = sql.match(/^ALTER TABLE songs ADD COLUMN ([a-z_]+)/);
    if (addColumnMatch) {
      this.columns.add(addColumnMatch[1]);
    }
  }
}

const baseSongColumns = [
  'id',
  'title',
  'artist',
  'album',
  'gradient_id',
  'duration',
  'date_created',
  'date_modified',
  'play_count',
  'last_played',
  'scroll_speed',
  'cover_image_uri',
];

describe('schemaMigrations', () => {
  it('adds missing song columns idempotently', async () => {
    const database = new FakeMigrationDatabase(baseSongColumns);

    await ensureSongColumns(database);
    await ensureSongColumns(database);

    expect(database.columns.has('text_case')).toBe(true);
    expect(database.columns.has('is_liked')).toBe(true);
    expect(database.columns.has('vocal_stem_uri')).toBe(true);
    expect(database.columns.has('instrumental_stem_uri')).toBe(true);
    expect(database.columns.has('separation_status')).toBe(true);
    expect(database.columns.has('separation_progress')).toBe(true);
    expect(database.columns.has('is_hidden')).toBe(true);

    const textCaseAdds = database.execCalls.filter(sql => sql.includes('ADD COLUMN text_case'));
    expect(textCaseAdds).toHaveLength(1);
  });

  it('runs ordered migrations and updates PRAGMA user_version', async () => {
    const database = new FakeMigrationDatabase(baseSongColumns, 0);

    await runSchemaMigrations(database);

    expect(database.execCalls[0]).toBe('BEGIN TRANSACTION');
    expect(database.execCalls).toContain(`PRAGMA user_version = ${CURRENT_SCHEMA_VERSION}`);
    expect(database.execCalls).toContain('COMMIT');
    expect(database.userVersion).toBe(CURRENT_SCHEMA_VERSION);
  });

  it('skips migration work when the database is already current', async () => {
    const database = new FakeMigrationDatabase(baseSongColumns, CURRENT_SCHEMA_VERSION);

    await runSchemaMigrations(database);

    expect(database.execCalls).toEqual([]);
  });

  it('rolls back when a migration step fails', async () => {
    const database = new FakeMigrationDatabase(baseSongColumns, 0);
    database.failOnSql = 'ADD COLUMN text_case';

    await expect(runSchemaMigrations(database)).rejects.toThrow('Injected failure');

    expect(database.execCalls).toContain('BEGIN TRANSACTION');
    expect(database.execCalls).toContain('ROLLBACK');
    expect(database.execCalls).not.toContain(`PRAGMA user_version = ${CURRENT_SCHEMA_VERSION}`);
    expect(database.userVersion).toBe(0);
  });
});
