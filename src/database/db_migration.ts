/**
 * Playlist Data Migration
 * One-time migration to create default "Liked Songs" playlist
 */

import { withDbTransaction } from './db';

const log = (msg: string, data?: unknown) => {
  console.log(`[DB] ${msg}`, data ?? '');
};

/**
 * One-time migration: Migrate existing liked songs to default playlist
 * CRITICAL: Must be called AFTER app renders via InteractionManager
 */
export const migratePlaylistData = async (): Promise<void> => {
  try {
    const migratedCount = await withDbTransaction(async (database) => {
      log('[MIGRATION] Starting playlist migration');

      // Check if default playlist already exists
      const existing = await database.getFirstAsync<{ id: string }>(
        'SELECT id FROM playlists WHERE is_default = 1 LIMIT 1'
      );

      if (existing) {
        log('[MIGRATION] Default playlist already exists, skipping migration');
        return null;
      }

      log('[MIGRATION] Creating default "Liked Songs" playlist...');

      const defaultPlaylistId = 'default_liked';
      const now = new Date().toISOString();

      await database.runAsync(
        `INSERT OR IGNORE INTO playlists
          (id, name, description, is_default, sort_order, date_created, date_modified)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [defaultPlaylistId, 'Liked Songs', 'Your favorite tracks', 1, 0, now, now]
      );

      await database.runAsync(
        `INSERT OR IGNORE INTO playlist_songs (playlist_id, song_id, added_at, sort_order)
         SELECT ?, id, ?, ? FROM songs WHERE is_liked = ?`,
        [defaultPlaylistId, now, 0, 1]
      );

      const count = await database.getFirstAsync<{ count: number }>(
        'SELECT COUNT(*) as count FROM playlist_songs WHERE playlist_id = ?',
        [defaultPlaylistId]
      );

      return count?.count ?? 0;
    });

    if (migratedCount === null) {
      return;
    }

    log(`[MIGRATION] Successfully migrated ${migratedCount} liked songs to default playlist`);
  } catch (error) {
    log('[MIGRATION] Failed to migrate playlist data:', error);
    // Don't throw - migration failure shouldn't crash the app
  }
};
