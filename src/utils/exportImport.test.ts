jest.mock('expo-file-system/legacy', () => ({
  documentDirectory: 'file:///documents/',
  writeAsStringAsync: jest.fn(),
  readAsStringAsync: jest.fn(),
  getInfoAsync: jest.fn(),
  EncodingType: {
    UTF8: 'utf8',
  },
}));

jest.mock('expo-document-picker', () => ({
  getDocumentAsync: jest.fn(),
}));

jest.mock('expo-sharing', () => ({
  isAvailableAsync: jest.fn(),
  shareAsync: jest.fn(),
}));

jest.mock('../database/queries', () => ({
  getAllSongsWithLyrics: jest.fn(),
  insertSong: jest.fn(),
  clearAllData: jest.fn(),
}));

import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { getAllSongsWithLyrics } from '../database/queries';
import { Song } from '../types/song';
import {
  exportAllSongs,
  exportSongToLrcFile,
  formatLrcTimestamp,
  getLrcFileName,
  sanitizeFilename,
  serializeSongToLrc,
  shareLrcFile,
} from './exportImport';

const mockedWriteAsStringAsync = jest.mocked(FileSystem.writeAsStringAsync);
const mockedGetInfoAsync = jest.mocked(FileSystem.getInfoAsync);
const mockedShareAsync = jest.mocked(Sharing.shareAsync);
const mockedSharingIsAvailableAsync = jest.mocked(Sharing.isAvailableAsync);
const mockedGetAllSongsWithLyrics = jest.mocked(getAllSongsWithLyrics);

const makeSong = (overrides: Partial<Song>): Song => ({
  id: 'song-1',
  title: 'Test Song',
  artist: 'Test Artist',
  album: undefined,
  gradientId: 'aurora',
  duration: 120,
  dateCreated: '2026-05-19T00:00:00.000Z',
  dateModified: '2026-05-19T00:00:00.000Z',
  playCount: 0,
  lyrics: [],
  ...overrides,
});

describe('sanitizeFilename', () => {
  it('leaves clean names untouched', () => {
    expect(sanitizeFilename('lyricflow-backup-1234567890')).toBe('lyricflow-backup-1234567890');
  });

  it('replaces colon', () => {
    expect(sanitizeFilename('My Song: Vol. 2')).toBe('My Song_ Vol. 2');
  });

  it('replaces forward slash', () => {
    expect(sanitizeFilename('AC/DC Greatest')).toBe('AC_DC Greatest');
  });

  it('replaces backslash', () => {
    expect(sanitizeFilename('path\\to\\song')).toBe('path_to_song');
  });

  it('replaces all Windows-reserved characters', () => {
    expect(sanitizeFilename('a\\b/c:d*e?f"g<h>i|j')).toBe('a_b_c_d_e_f_g_h_i_j');
  });

  it('strips control characters', () => {
    expect(sanitizeFilename('Song\x00Name\x1f')).toBe('SongName');
  });

  it('trims trailing spaces', () => {
    expect(sanitizeFilename('My Song   ')).toBe('My Song');
  });

  it('trims trailing dots', () => {
    expect(sanitizeFilename('My Song...')).toBe('My Song');
  });

  it('trims mixed trailing dots and spaces', () => {
    expect(sanitizeFilename('My Song . . ')).toBe('My Song');
  });

  it('truncates names over 200 characters', () => {
    const result = sanitizeFilename('a'.repeat(250));
    expect(result.length).toBeLessThanOrEqual(200);
  });

  it('does not end with a dot after truncation', () => {
    const result = sanitizeFilename('a'.repeat(198) + '..');
    expect(result.endsWith('.')).toBe(false);
  });

  it('returns fallback for empty string', () => {
    expect(sanitizeFilename('')).toBe('export');
  });

  it('returns fallback when input is only dots and spaces', () => {
    expect(sanitizeFilename('   ...')).toBe('export');
  });

  it('returns fallback for Windows device names', () => {
    expect(sanitizeFilename('CON')).toBe('export');
    expect(sanitizeFilename('LPT1.txt')).toBe('export');
  });

  it('produces identical output on repeated calls', () => {
    const input = 'Tum Hi Ho: Reprise / Final*';
    expect(sanitizeFilename(input)).toBe(sanitizeFilename(input));
  });
});

describe('exportAllSongs', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    mockedWriteAsStringAsync.mockReset();
    mockedGetAllSongsWithLyrics.mockReset();
  });

  it('writes the export payload to a sanitized filename', async () => {
    mockedGetAllSongsWithLyrics.mockResolvedValue([
      {
        id: 'song-1',
        title: 'Test Song',
        artist: 'Test Artist',
        lyrics: 'Hello world',
      },
    ] as any);
    mockedWriteAsStringAsync.mockResolvedValue();
    jest.spyOn(Date.prototype, 'toISOString').mockReturnValue('2026-05-17T10:11:12.345Z');

    const fileUri = await exportAllSongs();

    expect(fileUri).toBe('file:///documents/lyricflow-backup-2026-05-17T10_11_12.345Z.json');
    expect(mockedWriteAsStringAsync).toHaveBeenCalledWith(
      'file:///documents/lyricflow-backup-2026-05-17T10_11_12.345Z.json',
      expect.stringContaining('"exportDate": "2026-05-17T10:11:12.345Z"'),
      { encoding: FileSystem.EncodingType.UTF8 }
    );
  });
});

describe('LRC export', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    mockedWriteAsStringAsync.mockReset();
    mockedGetInfoAsync.mockReset();
    mockedShareAsync.mockReset();
    mockedSharingIsAvailableAsync.mockReset();
  });

  it('formats timestamps as LRC centiseconds', () => {
    expect(formatLrcTimestamp(0)).toBe('[00:00.00]');
    expect(formatLrcTimestamp(65.23)).toBe('[01:05.23]');
    expect(formatLrcTimestamp(59.999)).toBe('[01:00.00]');
    expect(formatLrcTimestamp(-1)).toBe('[00:00.00]');
  });

  it('serializes synced lyrics with metadata and timestamps', () => {
    const song = makeSong({
      title: 'Synced Song',
      artist: 'AC/DC',
      album: 'Live',
      lyrics: [
        { timestamp: 65.23, text: 'First line\nSecond line', lineOrder: 1 },
        { timestamp: 0, text: 'Intro', lineOrder: 0 },
        { timestamp: 123, text: '', lineOrder: 2 },
      ],
    });

    expect(serializeSongToLrc(song)).toBe(
      '[ti:Synced Song]\n' +
      '[ar:AC/DC]\n' +
      '[al:Live]\n\n' +
      '[00:00.00]Intro\n' +
      '[01:05.23]First line\n' +
      '[01:05.23]Second line\n' +
      '[02:03.00]\n'
    );
  });

  it('serializes plain lyrics without generated timestamps', () => {
    const song = makeSong({
      title: 'Plain Song',
      artist: undefined,
      lyrics: [
        { timestamp: 0, text: 'Second verse', lineOrder: 1 },
        { timestamp: 0, text: 'Opening line\nNext line', lineOrder: 0 },
      ],
    });

    expect(serializeSongToLrc(song)).toBe(
      '[ti:Plain Song]\n\n' +
      'Opening line\n' +
      'Next line\n' +
      'Second verse\n'
    );
  });

  it('builds sanitized artist-title LRC filenames', () => {
    const song = makeSong({ title: 'Finale: Take 2?', artist: 'AC/DC' });

    expect(getLrcFileName(song)).toBe('AC_DC - Finale_ Take 2_.lrc');
  });

  it('writes LRC content to a non-conflicting document file', async () => {
    const song = makeSong({
      title: 'Finale: Take 2?',
      artist: 'AC/DC',
      lyrics: [{ timestamp: 12.5, text: 'Hello', lineOrder: 0 }],
    });

    mockedGetInfoAsync
      .mockResolvedValueOnce({ exists: true } as any)
      .mockResolvedValueOnce({ exists: false } as any);
    mockedWriteAsStringAsync.mockResolvedValue();

    const result = await exportSongToLrcFile(song);

    expect(result).toEqual({
      fileName: 'AC_DC - Finale_ Take 2_.lrc',
      fileUri: 'file:///documents/AC_DC - Finale_ Take 2_ (1).lrc',
    });
    expect(mockedWriteAsStringAsync).toHaveBeenCalledWith(
      'file:///documents/AC_DC - Finale_ Take 2_ (1).lrc',
      expect.stringContaining('[00:12.50]Hello'),
      { encoding: FileSystem.EncodingType.UTF8 }
    );
  });

  it('surfaces file write failures', async () => {
    const song = makeSong({
      lyrics: [{ timestamp: 12.5, text: 'Hello', lineOrder: 0 }],
    });

    mockedGetInfoAsync.mockResolvedValue({ exists: false } as any);
    mockedWriteAsStringAsync.mockRejectedValue(new Error('permission denied'));

    await expect(exportSongToLrcFile(song)).rejects.toThrow('permission denied');
  });

  it('shares LRC files as plain text', async () => {
    mockedSharingIsAvailableAsync.mockResolvedValue(true);
    mockedShareAsync.mockResolvedValue();

    await shareLrcFile('file:///documents/song.lrc', { title: 'Song' });

    expect(mockedShareAsync).toHaveBeenCalledWith('file:///documents/song.lrc', {
      mimeType: 'text/plain',
      dialogTitle: 'Export LRC: Song',
      UTI: 'public.plain-text',
    });
  });

  it('rejects when sharing is unavailable', async () => {
    mockedSharingIsAvailableAsync.mockResolvedValue(false);

    await expect(shareLrcFile('file:///documents/song.lrc')).rejects.toThrow(
      'Sharing is not available on this device'
    );
    expect(mockedShareAsync).not.toHaveBeenCalled();
  });
});
