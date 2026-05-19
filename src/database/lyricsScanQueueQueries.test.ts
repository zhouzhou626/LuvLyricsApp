import {
  deleteCompletedLyricsScanJobs,
  deleteLyricsScanJob,
  getLyricsScanJobs,
  upsertLyricsScanJob,
} from './lyricsScanQueueQueries';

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

describe('lyricsScanQueueQueries', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useRealTimers();
  });

  it('upserts scan jobs with serialized log and boolean flags', async () => {
    await upsertLyricsScanJob({
      songId: 'song-1',
      title: 'Track',
      artist: 'Artist',
      album: 'Album',
      duration: 123,
      attempts: 2,
      status: 'failed',
      resultType: 'plain',
      isForcedSynced: true,
      log: ['Queued', 'Error: timeout'],
    });

    expect(mockRunAsync).toHaveBeenCalledTimes(1);
    const [sql, params] = mockRunAsync.mock.calls[0];
    expect(sql).toContain('INSERT INTO lyrics_scan_jobs');
    expect(params).toEqual([
      'song-1',
      'Track',
      'Artist',
      'Album',
      123,
      2,
      'failed',
      'plain',
      1,
      JSON.stringify(['Queued', 'Error: timeout']),
      expect.any(String),
      expect.any(String),
    ]);
  });

  it('maps rows into scan jobs and ignores invalid serialized fields', async () => {
    mockGetAllAsync.mockResolvedValue([
      {
        song_id: 'song-1',
        title: 'Track',
        artist: 'Artist',
        album: null,
        duration: null,
        attempts: null,
        status: 'scanning',
        result_type: 'synced',
        is_forced_synced: 1,
        log_json: JSON.stringify(['Queued', 10, 'Searching']),
      },
      {
        song_id: 'song-2',
        title: 'Broken',
        artist: 'Artist',
        album: 'Album',
        duration: 240,
        attempts: 1,
        status: 'unknown',
        result_type: 'weird',
        is_forced_synced: 0,
        log_json: '{bad json',
      },
    ]);

    await expect(getLyricsScanJobs()).resolves.toEqual([
      {
        songId: 'song-1',
        title: 'Track',
        artist: 'Artist',
        album: undefined,
        duration: 0,
        attempts: 0,
        status: 'scanning',
        resultType: 'synced',
        isForcedSynced: true,
        log: ['Queued', 'Searching'],
      },
      {
        songId: 'song-2',
        title: 'Broken',
        artist: 'Artist',
        album: 'Album',
        duration: 240,
        attempts: 1,
        status: 'pending',
        resultType: undefined,
        isForcedSynced: false,
        log: [],
      },
    ]);
  });

  it('deletes a single scan job by song id', async () => {
    await deleteLyricsScanJob('song-1');

    expect(mockRunAsync).toHaveBeenCalledWith(
      'DELETE FROM lyrics_scan_jobs WHERE song_id = ?',
      ['song-1']
    );
  });

  it('cleans completed jobs older than the retention window', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-05-20T00:00:00.000Z'));

    await deleteCompletedLyricsScanJobs(3);

    expect(mockRunAsync).toHaveBeenCalledWith(
      'DELETE FROM lyrics_scan_jobs WHERE status = ? AND updated_at < ?',
      ['completed', '2026-05-17T00:00:00.000Z']
    );
  });
});
