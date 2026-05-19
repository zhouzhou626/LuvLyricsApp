import {
  deleteCompletedDownloadJobs,
  deleteDownloadJob,
  getDownloadJobs,
  reconcileRestoredDownloadJob,
  upsertDownloadJob,
} from './downloadQueueQueries';
import { UnifiedSong } from '../types/song';

const mockRunAsync = jest.fn();
const mockGetAllAsync = jest.fn();
const mockDb = {
  runAsync: mockRunAsync,
  getAllAsync: mockGetAllAsync,
};

jest.mock('./db', () => ({
  withDbRead: jest.fn((operation) => operation(mockDb)),
  withDbWrite: jest.fn((operation) => operation(mockDb)),
}));

const song: UnifiedSong = {
  id: 'song-1',
  title: 'Track',
  artist: 'Artist',
  highResArt: 'https://example.com/cover.jpg',
  downloadUrl: 'https://example.com/audio.mp3',
  source: 'SoundCloud',
  duration: 180,
};

describe('downloadQueueQueries', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useRealTimers();
  });

  it('upserts download jobs with serialized song metadata', async () => {
    await upsertDownloadJob({
      id: 'song-1',
      song,
      status: 'downloading',
      progress: 0.4,
      stageStatus: 'Downloading audio...',
      targetPlaylistId: 'playlist-1',
      sortOrder: 2,
    });

    expect(mockRunAsync).toHaveBeenCalledTimes(1);
    const [sql, params] = mockRunAsync.mock.calls[0];
    expect(sql).toContain('INSERT INTO download_jobs');
    expect(params).toEqual([
      'song-1',
      JSON.stringify(song),
      'downloading',
      0.4,
      'Downloading audio...',
      null,
      'playlist-1',
      2,
      expect.any(String),
      expect.any(String),
    ]);
  });

  it('maps rows into download jobs with safe fallbacks', async () => {
    mockGetAllAsync.mockResolvedValue([
      {
        id: 'song-1',
        song_json: JSON.stringify(song),
        status: 'paused',
        progress: 0.5,
        stage_status: 'Paused',
        error_message: null,
        target_playlist_id: null,
        sort_order: null,
      },
      {
        id: 'broken-song',
        song_json: '{bad json',
        status: 'unknown',
        progress: null,
        stage_status: null,
        error_message: 'Bad metadata',
        target_playlist_id: 'playlist-1',
        sort_order: 3,
      },
    ]);

    await expect(getDownloadJobs()).resolves.toEqual([
      {
        id: 'song-1',
        song,
        status: 'paused',
        progress: 0.5,
        stageStatus: 'Paused',
        error: undefined,
        targetPlaylistId: undefined,
        sortOrder: undefined,
      },
      {
        id: 'broken-song',
        song: {
          id: 'broken-song',
          title: 'Unknown Title',
          artist: 'Unknown Artist',
          highResArt: '',
          downloadUrl: '',
          source: 'Local',
        },
        status: 'failed',
        progress: 0,
        stageStatus: undefined,
        error: 'Bad metadata',
        targetPlaylistId: 'playlist-1',
        sortOrder: 3,
      },
    ]);
  });

  it('reconciles stale active jobs into retryable failures', () => {
    expect(
      reconcileRestoredDownloadJob({
        id: 'song-1',
        song,
        status: 'downloading',
        progress: 0.5,
        stageStatus: 'Downloading audio...',
      })
    ).toEqual({
      id: 'song-1',
      song,
      status: 'failed',
      progress: 0.5,
      stageStatus: 'Retry available',
      error: 'Download was interrupted by app restart. Tap retry to download again.',
    });
  });

  it('keeps paused jobs unchanged during reconciliation', () => {
    const pausedJob = {
      id: 'song-1',
      song,
      status: 'paused' as const,
      progress: 0.5,
      stageStatus: 'Paused',
    };

    expect(reconcileRestoredDownloadJob(pausedJob)).toBe(pausedJob);
  });

  it('deletes a single download job by id', async () => {
    await deleteDownloadJob('song-1');

    expect(mockRunAsync).toHaveBeenCalledWith('DELETE FROM download_jobs WHERE id = ?', ['song-1']);
  });

  it('clears completed download jobs immediately when no retention window is provided', async () => {
    await deleteCompletedDownloadJobs();

    expect(mockRunAsync).toHaveBeenCalledWith('DELETE FROM download_jobs WHERE status = ?', [
      'completed',
    ]);
  });

  it('cleans completed download jobs older than the retention window', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-05-20T00:00:00.000Z'));

    await deleteCompletedDownloadJobs(7);

    expect(mockRunAsync).toHaveBeenCalledWith(
      'DELETE FROM download_jobs WHERE status = ? AND updated_at < ?',
      ['completed', '2026-05-13T00:00:00.000Z']
    );
  });
});
