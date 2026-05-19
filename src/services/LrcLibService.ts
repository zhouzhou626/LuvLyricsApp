/**
 * Service for interacting with LRCLIB API
 * https://lrclib.net/docs
 */

import { LyricLine } from '../types/song';
import { parseTimestampedLyrics, hasValidTimestamps } from '../utils/timestampParser';
import {
  fetchWithResilience,
  getProviderFetchErrorSummary,
  ProviderFetchError,
} from './networkResilience';


const BASE_URL = 'https://lrclib.net/api';

export interface LrcLibTrack {
  id: number;
  trackName: string;
  artistName: string;
  albumName: string;
  duration: number;
  instrumental: boolean;
  plainLyrics: string;
  syncedLyrics: string;
}

export const LrcLibService = {
  /**
   * Search for lyrics by query or specific fields
   */
  search: async (params: string | { track_name?: string; artist_name?: string; album_name?: string; q?: string }): Promise<LrcLibTrack[]> => {
    try {
      let queryPath = '';
      if (typeof params === 'string') {
        queryPath = `/search?q=${encodeURIComponent(params)}`;
      } else {
        const querySegments = Object.entries(params)
          .filter(([_, v]) => v)
          .map(([k, v]) => `${k}=${encodeURIComponent(v as string)}`);
        queryPath = `/search?${querySegments.join('&')}`;
      }

      const searchUrl = `${BASE_URL}${queryPath}`;
      console.log('[LrcLibService] Searching LRCLIB:', searchUrl);
      
      const response = await fetchWithResilience(searchUrl, {
        method: 'GET',
        headers: {
          'User-Agent': 'LuvLyrics/1.0 (Mobile; Android)',
          'Accept': 'application/json',
        }
      }, {
        provider: 'LRCLIB',
        operation: 'search',
        timeoutMs: 10000,
        retries: 1,
      });
      
      if (!response.ok) {
        throw new Error(`LRCLIB Search failed: ${response.status} ${response.statusText}`);
      }
      return await response.json();
    } catch (error: unknown) {
      if (error instanceof ProviderFetchError && error.kind === 'timeout') {
         console.warn('[LrcLibService] Search timed out');
      } else {
         console.error('[LrcLibService] Search error:', getProviderFetchErrorSummary(error));
      }
      return [];
    }
  },

  /**
   * Get specific lyrics by parameters (more precise than search)
   */
  getLyrics: async (
    trackName: string, 
    artistName: string, 
    albumName?: string, 
    duration?: number
  ): Promise<LrcLibTrack | null> => {
    try {
      // LRCLIB API uses specific query parameters
      let url = `${BASE_URL}/get?track_name=${encodeURIComponent(trackName)}&artist_name=${encodeURIComponent(artistName)}`;
      if (albumName) url += `&album_name=${encodeURIComponent(albumName)}`;
      if (duration) url += `&duration=${duration}`;
      
      console.log('[LrcLibService] Getting lyrics from:', url);
      
      const response = await fetchWithResilience(url, {
        method: 'GET',
        headers: {
          'User-Agent': 'LuvLyrics/1.0 (Mobile; Android)',
          'Accept': 'application/json',
        }
      }, {
        provider: 'LRCLIB',
        operation: 'get lyrics',
        timeoutMs: 10000,
        retries: 1,
      });
      
      if (!response.ok) {
        if (response.status === 404) return null;
        throw new Error(`LRCLIB Get failed: ${response.status} ${response.statusText}`);
      }
      return await response.json();
    } catch (error: unknown) {
      if (error instanceof ProviderFetchError && error.kind === 'timeout') {
         console.warn('[LrcLibService] GetLyrics timed out');
      } else {
         console.error('[LrcLibService] GetLyrics error:', getProviderFetchErrorSummary(error));
      }
      return null;
    }
  },

  /**
   * Parse LRC format string into LyricLine[]
   */
  /**
   * Parse LRC format string into LyricLine[]
   * Uses centralized parser for robustness, falls back to interpolation for plain text.
   */
  parseLrc: (lrcContent: string, duration: number = 180): LyricLine[] => {
    if (!lrcContent) return [];
    
    // 1. Try to parse as Synced Lyrics using robust utility
    if (hasValidTimestamps(lrcContent)) {
        return parseTimestampedLyrics(lrcContent);
    }
    
    // 2. PLAIN TEXT FALLBACK (Interpolated Timestamps)
    // If no timestamps found, distribute lines evenly across duration
    const lines = lrcContent.split('\n');
    const result: LyricLine[] = [];
    const safeDuration = duration > 0 ? duration : 180;
    
    const meaningfulLines = lines.map(l => l.trim()).filter(l => l.length > 0);
    const totalLines = meaningfulLines.length;
    
    if (totalLines > 0) {
        const timePerLine = safeDuration / totalLines;
        meaningfulLines.forEach((text, index) => {
            result.push({
                timestamp: index * timePerLine,
                text,
                lineOrder: index
            });
        });
    }
    
    return result;
  }
};
