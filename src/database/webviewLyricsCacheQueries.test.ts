jest.mock('./db', () => ({
  withDbRead: jest.fn(),
  withDbWrite: jest.fn(),
}));

import { withDbRead, withDbWrite } from './db';
import {
  deleteExpiredWebViewLyricsCache,
  getWebViewLyricsCache,
  upsertWebViewLyricsCache,
} from './webviewLyricsCacheQueries';

const mockedWithDbRead = withDbRead as jest.MockedFunction<typeof withDbRead>;
const mockedWithDbWrite = withDbWrite as jest.MockedFunction<typeof withDbWrite>;

describe('webviewLyricsCacheQueries', () => {
  const db = {
    runAsync: jest.fn(),
    getFirstAsync: jest.fn(),
  };

  beforeEach(() => {
    db.runAsync.mockReset();
    db.getFirstAsync.mockReset();
    mockedWithDbRead.mockImplementation(async (operation) => operation(db as any));
    mockedWithDbWrite.mockImplementation(async (operation) => operation(db as any));
  });

  it('upserts cache entries keyed by song id', async () => {
    await upsertWebViewLyricsCache({
      songId: 'song-1',
      songTitle: 'Song Title',
      songArtist: 'Artist',
      sourceUrl: 'https://example.com/lyrics',
      lyricsText: 'hello lyrics',
      cachedAt: '2026-05-20T00:00:00.000Z',
    });

    expect(db.runAsync).toHaveBeenCalledWith(
      expect.stringContaining('ON CONFLICT(song_id) DO UPDATE'),
      [
        'song-1',
        'Song Title',
        'Artist',
        'https://example.com/lyrics',
        'hello lyrics',
        '2026-05-20T00:00:00.000Z',
      ]
    );
  });

  it('returns mapped cache rows', async () => {
    db.getFirstAsync.mockResolvedValue({
      song_id: 'song-1',
      song_title: 'Song Title',
      song_artist: null,
      source_url: 'https://example.com/lyrics',
      lyrics_text: 'hello lyrics',
      cached_at: '2026-05-20T00:00:00.000Z',
    });

    await expect(getWebViewLyricsCache('song-1')).resolves.toEqual({
      songId: 'song-1',
      songTitle: 'Song Title',
      songArtist: undefined,
      sourceUrl: 'https://example.com/lyrics',
      lyricsText: 'hello lyrics',
      cachedAt: '2026-05-20T00:00:00.000Z',
    });
  });

  it('treats empty cached text as missing cache', async () => {
    db.getFirstAsync.mockResolvedValue({
      song_id: 'song-1',
      song_title: 'Song Title',
      song_artist: 'Artist',
      source_url: 'https://example.com/lyrics',
      lyrics_text: '   ',
      cached_at: '2026-05-20T00:00:00.000Z',
    });

    await expect(getWebViewLyricsCache('song-1')).resolves.toBeNull();
  });

  it('deletes entries older than the 30 day ttl', async () => {
    await deleteExpiredWebViewLyricsCache(new Date('2026-05-20T12:00:00.000Z'));

    expect(db.runAsync).toHaveBeenCalledWith(
      'DELETE FROM webview_lyrics_cache WHERE cached_at < ?',
      ['2026-04-20T12:00:00.000Z']
    );
  });
});
