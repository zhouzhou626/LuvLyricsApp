/**
 * LyricFlow - Export/Import Utilities
 */

import * as FileSystem from 'expo-file-system/legacy';
import * as DocumentPicker from 'expo-document-picker';
import * as Sharing from 'expo-sharing';
import { LyricLine, Song } from '../types/song';
import { getAllSongsWithLyrics, insertSong } from '../database/queries';

// Export format version for compatibility
const EXPORT_VERSION = '1.0';

/**
 * Sanitizes a string for safe use as a filename across
 * Windows, iOS, and Android.
 *
 * - Replaces reserved chars: \ / : * ? " < > |
 * - Removes control characters (0x00-0x1f, 0x7f)
 * - Trims trailing dots and spaces (Windows path bug)
 * - Truncates to 200 chars to stay well under FS limits
 * - Avoids Windows reserved device names
 * - Falls back to 'export' if the result collapses to empty
 */
export function sanitizeFilename(name: string): string {
  const RESERVED = /[\\/:*?"<>|]/g;
  const CONTROL = /[\x00-\x1f\x7f]/g;
  const WINDOWS_DEVICE_NAME =
    /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

  let safe = name
    .replace(RESERVED, '_')
    .replace(CONTROL, '')
    .replace(/[\s.]+$/, '')
    .trim();

  if (safe.length > 200) {
    safe = safe.slice(0, 200).replace(/[\s.]+$/, '').trim();
  }

  if (!safe || WINDOWS_DEVICE_NAME.test(safe)) {
    return 'export';
  }

  return safe;
}

export interface LrcExportResult {
  fileUri: string;
  fileName: string;
}

interface ExportData {
  version: string;
  exportDate: string;
  songs: Song[];
}

const joinFileUri = (directoryUri: string, fileName: string): string => {
  return `${directoryUri.endsWith('/') ? directoryUri : `${directoryUri}/`}${fileName}`;
};

const splitLyricText = (text: string): string[] => {
  return text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
};

const cleanMetadataValue = (value?: string): string | undefined => {
  const cleaned = value?.replace(/\r\n|\r|\n/g, ' ').trim();
  return cleaned || undefined;
};

const sortByTimeline = (lyrics: LyricLine[]): LyricLine[] => {
  return lyrics
    .map((line, index) => ({ line, index }))
    .sort((a, b) => {
      const timestampDiff = a.line.timestamp - b.line.timestamp;
      if (timestampDiff !== 0) return timestampDiff;
      return (a.line.lineOrder ?? a.index) - (b.line.lineOrder ?? b.index);
    })
    .map(({ line }) => line);
};

const sortByLineOrder = (lyrics: LyricLine[]): LyricLine[] => {
  return lyrics
    .map((line, index) => ({ line, index }))
    .sort((a, b) => (a.line.lineOrder ?? a.index) - (b.line.lineOrder ?? b.index))
    .map(({ line }) => line);
};

const hasSyncedTimestamps = (lyrics: LyricLine[]): boolean => {
  return lyrics.some((line) => Number.isFinite(line.timestamp) && line.timestamp > 0);
};

export const formatLrcTimestamp = (timestampSeconds: number): string => {
  const safeSeconds = Number.isFinite(timestampSeconds) && timestampSeconds > 0
    ? timestampSeconds
    : 0;
  const totalCentiseconds = Math.round(safeSeconds * 100);
  const minutes = Math.floor(totalCentiseconds / 6000);
  const seconds = Math.floor((totalCentiseconds % 6000) / 100);
  const centiseconds = totalCentiseconds % 100;

  return `[${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}.${centiseconds.toString().padStart(2, '0')}]`;
};

export const getLrcFileName = (song: Pick<Song, 'title' | 'artist'>): string => {
  const baseName = cleanMetadataValue(song.artist)
    ? `${cleanMetadataValue(song.artist)} - ${song.title}`
    : song.title;

  return `${sanitizeFilename(baseName)}.lrc`;
};

export const serializeSongToLrc = (song: Song): string => {
  const metadataLines = [
    ['ti', cleanMetadataValue(song.title)],
    ['ar', cleanMetadataValue(song.artist)],
    ['al', cleanMetadataValue(song.album)],
  ]
    .filter((entry): entry is [string, string] => Boolean(entry[1]))
    .map(([tag, value]) => `[${tag}:${value}]`);

  const bodyLines = hasSyncedTimestamps(song.lyrics)
    ? sortByTimeline(song.lyrics).flatMap((line) =>
        splitLyricText(line.text).map((text) => `${formatLrcTimestamp(line.timestamp)}${text}`)
      )
    : sortByLineOrder(song.lyrics).flatMap((line) => splitLyricText(line.text));

  return [metadataLines.join('\n'), bodyLines.join('\n')]
    .filter(Boolean)
    .join('\n\n')
    .trimEnd()
    + '\n';
};

const getUniqueFileUri = async (directoryUri: string, fileName: string): Promise<string> => {
  const extensionIndex = fileName.lastIndexOf('.');
  const baseName = extensionIndex > 0 ? fileName.slice(0, extensionIndex) : fileName;
  const extension = extensionIndex > 0 ? fileName.slice(extensionIndex) : '';

  let candidate = joinFileUri(directoryUri, fileName);

  for (let suffix = 1; suffix <= 99; suffix++) {
    const info = await FileSystem.getInfoAsync(candidate);
    if (!info.exists) {
      return candidate;
    }

    candidate = joinFileUri(directoryUri, `${baseName} (${suffix})${extension}`);
  }

  return joinFileUri(directoryUri, `${baseName}-${Date.now()}${extension}`);
};

export const exportSongToLrcFile = async (song: Song): Promise<LrcExportResult> => {
  const documentDirectory = FileSystem.documentDirectory;
  if (!documentDirectory) {
    throw new Error('Document directory is not available on this device');
  }

  const fileName = getLrcFileName(song);
  const fileUri = await getUniqueFileUri(documentDirectory, fileName);
  const lrcContent = serializeSongToLrc(song);

  await FileSystem.writeAsStringAsync(fileUri, lrcContent, {
    encoding: FileSystem.EncodingType.UTF8,
  });

  return { fileUri, fileName };
};

/**
 * Export all songs to JSON file
 * @returns File URI of exported file
 */
export const exportAllSongs = async (): Promise<string> => {
  const songs = await getAllSongsWithLyrics();
  const exportDate = new Date().toISOString();

  const exportData: ExportData = {
    version: EXPORT_VERSION,
    exportDate,
    songs,
  };

  const jsonString = JSON.stringify(exportData, null, 2);
  const fileName = `${sanitizeFilename(`lyricflow-backup-${exportDate}`)}.json`;
  const fileUri = FileSystem.documentDirectory + fileName;

  await FileSystem.writeAsStringAsync(fileUri, jsonString, {
    encoding: FileSystem.EncodingType.UTF8,
  });

  return fileUri;
};

/**
 * Share exported file
 * @param fileUri - URI of file to share
 */
export const shareExportedFile = async (fileUri: string): Promise<void> => {
  const isAvailable = await Sharing.isAvailableAsync();

  if (isAvailable) {
    await Sharing.shareAsync(fileUri, {
      mimeType: 'application/json',
      dialogTitle: 'Export LyricFlow Backup',
    });
  } else {
    throw new Error('Sharing is not available on this device');
  }
};

export const shareLrcFile = async (
  fileUri: string,
  song?: Pick<Song, 'title'>
): Promise<void> => {
  const isAvailable = await Sharing.isAvailableAsync();

  if (isAvailable) {
    await Sharing.shareAsync(fileUri, {
      mimeType: 'text/plain',
      dialogTitle: song ? `Export LRC: ${song.title}` : 'Export LRC File',
      UTI: 'public.plain-text',
    });
  } else {
    throw new Error('Sharing is not available on this device');
  }
};

/**
 * Import songs from JSON file content
 * @returns Number of songs imported
 */
export const importSongsFromJson = async (): Promise<number> => {
  try {
    const result = await DocumentPicker.getDocumentAsync({
      type: 'application/json',
      copyToCacheDirectory: true,
    });

    if (result.canceled || !result.assets || result.assets.length === 0) {
      return 0;
    }

    const fileUri = result.assets[0].uri;
    const jsonContent = await FileSystem.readAsStringAsync(fileUri);
    const data = JSON.parse(jsonContent) as ExportData;

    // Validate format
    if (!data.version || !data.songs || !Array.isArray(data.songs)) {
      throw new Error('Invalid backup file format');
    }

    // Insert songs
    let importedCount = 0;
    for (const song of data.songs) {
      try {
        // Check if song exists to decide on update vs insert or skip
        // For simplicity in this offline app, we'll try to insert and ignore clashes or generate new IDs if needed
        // But better user experience is to skip duplicates based on ID
        await insertSong(song);
        importedCount++;
      } catch (error) {
        // ID conflict likely, skip or handle
        console.warn(`Skipping song ${song.title} due to import error`, error);
      }
    }

    return importedCount;
  } catch (error) {
    console.error('Import failed:', error);
    throw error;
  }
};

/**
 * Get storage usage info
 * @returns Object with total size in bytes and formatted string
 */
export const getStorageInfo = async (): Promise<{ bytes: number; formatted: string }> => {
  const docDir = FileSystem.documentDirectory;
  if (!docDir) return { bytes: 0, formatted: '0 KB' };

  try {
    const info = await FileSystem.getInfoAsync(docDir);
    const bytes = info.exists && 'size' in info ? info.size : 0;

    // Format bytes
    if (bytes < 1024) return { bytes, formatted: `${bytes} B` };
    if (bytes < 1024 * 1024) return { bytes, formatted: `${(bytes / 1024).toFixed(1)} KB` };
    return { bytes, formatted: `${(bytes / (1024 * 1024)).toFixed(1)} MB` };
  } catch {
    return { bytes: 0, formatted: '0 KB' };
  }
};
