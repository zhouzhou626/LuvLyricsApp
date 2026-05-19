import { UnifiedSong } from '../types/song';
import { withDbRead, withDbWrite } from './db';

export type DownloadJobStatus =
  | 'pending'
  | 'staging'
  | 'downloading'
  | 'completed'
  | 'failed'
  | 'paused';

export interface PersistedDownloadQueueItem {
  id: string;
  song: UnifiedSong;
  status: DownloadJobStatus;
  progress: number;
  stageStatus?: string;
  error?: string;
  targetPlaylistId?: string;
  sortOrder?: number;
}

interface DownloadJobRow {
  id: string;
  song_json: string;
  status: string;
  progress: number | null;
  stage_status: string | null;
  error_message: string | null;
  target_playlist_id: string | null;
  sort_order: number | null;
}

const VALID_STATUSES: DownloadJobStatus[] = [
  'pending',
  'staging',
  'downloading',
  'completed',
  'failed',
  'paused',
];

const isDownloadJobStatus = (status: string): status is DownloadJobStatus =>
  VALID_STATUSES.includes(status as DownloadJobStatus);

const isUnifiedSong = (value: unknown): value is UnifiedSong => {
  if (!value || typeof value !== 'object') return false;

  const song = value as Partial<UnifiedSong>;
  return (
    typeof song.id === 'string' &&
    typeof song.title === 'string' &&
    typeof song.artist === 'string' &&
    typeof song.highResArt === 'string' &&
    typeof song.downloadUrl === 'string' &&
    typeof song.source === 'string'
  );
};

const parseSong = (songJson: string, fallbackId: string): UnifiedSong => {
  try {
    const parsed: unknown = JSON.parse(songJson);
    if (isUnifiedSong(parsed)) {
      return parsed;
    }
  } catch {
    // Fall through to a visible failed item with enough metadata to remove/retry safely.
  }

  return {
    id: fallbackId,
    title: 'Unknown Title',
    artist: 'Unknown Artist',
    highResArt: '',
    downloadUrl: '',
    source: 'Local',
  };
};

const toPersistedDownloadQueueItem = (row: DownloadJobRow): PersistedDownloadQueueItem => ({
  id: row.id,
  song: parseSong(row.song_json, row.id),
  status: isDownloadJobStatus(row.status) ? row.status : 'failed',
  progress: row.progress ?? 0,
  stageStatus: row.stage_status ?? undefined,
  error: row.error_message ?? undefined,
  targetPlaylistId: row.target_playlist_id ?? undefined,
  sortOrder: row.sort_order ?? undefined,
});

export const reconcileRestoredDownloadJob = (
  item: PersistedDownloadQueueItem
): PersistedDownloadQueueItem => {
  if (item.status !== 'downloading' && item.status !== 'staging') {
    return item;
  }

  return {
    ...item,
    status: 'failed',
    stageStatus: 'Retry available',
    error: 'Download was interrupted by app restart. Tap retry to download again.',
  };
};

export const upsertDownloadJob = async (item: PersistedDownloadQueueItem): Promise<void> => {
  const now = new Date().toISOString();

  await withDbWrite(async (db) => {
    await db.runAsync(
      `
      INSERT INTO download_jobs (
        id,
        song_json,
        status,
        progress,
        stage_status,
        error_message,
        target_playlist_id,
        sort_order,
        created_at,
        updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        song_json = excluded.song_json,
        status = excluded.status,
        progress = excluded.progress,
        stage_status = excluded.stage_status,
        error_message = excluded.error_message,
        target_playlist_id = excluded.target_playlist_id,
        sort_order = excluded.sort_order,
        updated_at = excluded.updated_at
      `,
      [
        item.id,
        JSON.stringify(item.song),
        item.status,
        item.progress,
        item.stageStatus ?? null,
        item.error ?? null,
        item.targetPlaylistId ?? null,
        item.sortOrder ?? null,
        now,
        now,
      ]
    );
  });
};

export const getDownloadJobs = async (): Promise<PersistedDownloadQueueItem[]> => {
  return withDbRead(async (db) => {
    const rows = await db.getAllAsync<DownloadJobRow>(
      `
      SELECT
        id,
        song_json,
        status,
        progress,
        stage_status,
        error_message,
        target_playlist_id,
        sort_order
      FROM download_jobs
      ORDER BY updated_at ASC
      `
    );

    return rows.map(toPersistedDownloadQueueItem);
  });
};

export const deleteDownloadJob = async (id: string): Promise<void> => {
  await withDbWrite(async (db) => {
    await db.runAsync('DELETE FROM download_jobs WHERE id = ?', [id]);
  });
};

export const deleteCompletedDownloadJobs = async (olderThanDays?: number): Promise<void> => {
  await withDbWrite(async (db) => {
    if (olderThanDays === undefined) {
      await db.runAsync('DELETE FROM download_jobs WHERE status = ?', ['completed']);
      return;
    }

    const cutoff = new Date(Date.now() - olderThanDays * 24 * 60 * 60 * 1000).toISOString();
    await db.runAsync(
      'DELETE FROM download_jobs WHERE status = ? AND updated_at < ?',
      ['completed', cutoff]
    );
  });
};
