# Database Migrations

LuvLyrics tracks SQLite schema versions with `PRAGMA user_version`.
Schema changes should go through `src/database/schemaMigrations.ts`, not
one-off checks inside `initializeTables`.

## Authoring Rules

1. Add a new migration entry with the next integer `version`.
2. Keep each migration idempotent. Check existing tables, columns, or indexes
   before applying additive changes.
3. Keep migrations ordered and deterministic. Do not branch on app UI state or
   remote network responses.
4. Let `runSchemaMigrations` manage the transaction and `user_version` update.
5. Log the start and end of each step, and rethrow failures so database
   initialization can recover consistently.

## Current Flow

`initializeTables` creates the latest base schema for fresh installs, then
`runSchemaMigrations` upgrades older local databases to the current schema
version. Data backfills that are not schema changes should remain separate from
schema migrations.
