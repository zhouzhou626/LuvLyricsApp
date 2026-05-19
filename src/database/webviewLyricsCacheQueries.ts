import { withDbRead, withDbWrite } from './db';

export interface WebViewLyricsCacheEntry {
  songId: string;
  songTitle: string;
  songArtist?: string;
  sourceUrl: string;
  lyricsText: string;
  cachedAt: string;
}

interface WebViewLyricsCacheRow {
  song_id: string;
  song_title: string;
  song_artist: string | null;
  source_url: string;
  lyrics_text: string;
  cached_at: string;
}

export const WEBVIEW_LYRICS_CACHE_TTL_DAYS = 30;

const mapRow = (row: WebViewLyricsCacheRow): WebViewLyricsCacheEntry => ({
  songId: row.song_id,
  songTitle: row.song_title,
  songArtist: row.song_artist ?? undefined,
  sourceUrl: row.source_url,
  lyricsText: row.lyrics_text,
  cachedAt: row.cached_at,
});

export const upsertWebViewLyricsCache = async (
  entry: WebViewLyricsCacheEntry
): Promise<void> => {
  await withDbWrite(async (db) => {
    await db.runAsync(
      `
        INSERT INTO webview_lyrics_cache
          (song_id, song_title, song_artist, source_url, lyrics_text, cached_at)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(song_id) DO UPDATE SET
          song_title = excluded.song_title,
          song_artist = excluded.song_artist,
          source_url = excluded.source_url,
          lyrics_text = excluded.lyrics_text,
          cached_at = excluded.cached_at
      `,
      [
        entry.songId,
        entry.songTitle,
        entry.songArtist ?? null,
        entry.sourceUrl,
        entry.lyricsText,
        entry.cachedAt,
      ]
    );
  });
};

export const getWebViewLyricsCache = async (
  songId: string
): Promise<WebViewLyricsCacheEntry | null> => {
  return withDbRead(async (db) => {
    const row = await db.getFirstAsync<WebViewLyricsCacheRow>(
      `
        SELECT song_id, song_title, song_artist, source_url, lyrics_text, cached_at
        FROM webview_lyrics_cache
        WHERE song_id = ?
      `,
      [songId]
    );

    if (!row || !row.lyrics_text.trim()) {
      return null;
    }

    return mapRow(row);
  });
};

export const deleteExpiredWebViewLyricsCache = async (
  now: Date = new Date()
): Promise<void> => {
  const cutoff = new Date(
    now.getTime() - WEBVIEW_LYRICS_CACHE_TTL_DAYS * 24 * 60 * 60 * 1000
  ).toISOString();

  await withDbWrite(async (db) => {
    await db.runAsync(
      'DELETE FROM webview_lyrics_cache WHERE cached_at < ?',
      [cutoff]
    );
  });
};
