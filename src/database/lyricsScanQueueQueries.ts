import { withDbRead, withDbWrite } from './db';

export type LyricsScanJobStatus = 'pending' | 'scanning' | 'completed' | 'failed';
export type LyricsScanJobResultType = 'synced' | 'plain' | 'none';

export interface PersistedLyricsScanJob {
  songId: string;
  title: string;
  artist: string;
  album?: string;
  duration: number;
  attempts: number;
  status: LyricsScanJobStatus;
  resultType?: LyricsScanJobResultType;
  isForcedSynced?: boolean;
  log: string[];
}

interface LyricsScanJobRow {
  song_id: string;
  title: string;
  artist: string;
  album: string | null;
  duration: number | null;
  attempts: number | null;
  status: string;
  result_type: string | null;
  is_forced_synced: number | null;
  log_json: string | null;
}

const VALID_STATUSES: LyricsScanJobStatus[] = ['pending', 'scanning', 'completed', 'failed'];
const VALID_RESULT_TYPES: LyricsScanJobResultType[] = ['synced', 'plain', 'none'];

const isLyricsScanJobStatus = (status: string): status is LyricsScanJobStatus =>
  VALID_STATUSES.includes(status as LyricsScanJobStatus);

const isLyricsScanJobResultType = (resultType: string): resultType is LyricsScanJobResultType =>
  VALID_RESULT_TYPES.includes(resultType as LyricsScanJobResultType);

const parseLog = (logJson: string | null): string[] => {
  if (!logJson) return [];

  try {
    const parsed = JSON.parse(logJson);
    return Array.isArray(parsed)
      ? parsed.filter((entry): entry is string => typeof entry === 'string')
      : [];
  } catch {
    return [];
  }
};

const toPersistedLyricsScanJob = (row: LyricsScanJobRow): PersistedLyricsScanJob => ({
  songId: row.song_id,
  title: row.title,
  artist: row.artist,
  album: row.album ?? undefined,
  duration: row.duration ?? 0,
  attempts: row.attempts ?? 0,
  status: isLyricsScanJobStatus(row.status) ? row.status : 'pending',
  resultType: row.result_type && isLyricsScanJobResultType(row.result_type) ? row.result_type : undefined,
  isForcedSynced: row.is_forced_synced === 1,
  log: parseLog(row.log_json),
});

export const upsertLyricsScanJob = async (job: PersistedLyricsScanJob): Promise<void> => {
  const now = new Date().toISOString();

  await withDbWrite(async (db) => {
    await db.runAsync(
      `
      INSERT INTO lyrics_scan_jobs (
        song_id,
        title,
        artist,
        album,
        duration,
        attempts,
        status,
        result_type,
        is_forced_synced,
        log_json,
        created_at,
        updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(song_id) DO UPDATE SET
        title = excluded.title,
        artist = excluded.artist,
        album = excluded.album,
        duration = excluded.duration,
        attempts = excluded.attempts,
        status = excluded.status,
        result_type = excluded.result_type,
        is_forced_synced = excluded.is_forced_synced,
        log_json = excluded.log_json,
        updated_at = excluded.updated_at
      `,
      [
        job.songId,
        job.title,
        job.artist,
        job.album ?? null,
        job.duration,
        job.attempts,
        job.status,
        job.resultType ?? null,
        job.isForcedSynced ? 1 : 0,
        JSON.stringify(job.log),
        now,
        now,
      ]
    );
  });
};

export const getLyricsScanJobs = async (): Promise<PersistedLyricsScanJob[]> => {
  return withDbRead(async (db) => {
    const rows = await db.getAllAsync<LyricsScanJobRow>(
      `
      SELECT
        song_id,
        title,
        artist,
        album,
        duration,
        attempts,
        status,
        result_type,
        is_forced_synced,
        log_json
      FROM lyrics_scan_jobs
      ORDER BY updated_at ASC
      `
    );

    return rows.map(toPersistedLyricsScanJob);
  });
};

export const deleteLyricsScanJob = async (songId: string): Promise<void> => {
  await withDbWrite(async (db) => {
    await db.runAsync('DELETE FROM lyrics_scan_jobs WHERE song_id = ?', [songId]);
  });
};

export const deleteCompletedLyricsScanJobs = async (olderThanDays = 7): Promise<void> => {
  const cutoff = new Date(Date.now() - olderThanDays * 24 * 60 * 60 * 1000).toISOString();

  await withDbWrite(async (db) => {
    await db.runAsync(
      'DELETE FROM lyrics_scan_jobs WHERE status = ? AND updated_at < ?',
      ['completed', cutoff]
    );
  });
};
