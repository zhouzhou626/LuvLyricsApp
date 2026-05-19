import { create } from 'zustand';
import { Song } from '../types/song';

import {
  deleteCompletedLyricsScanJobs,
  deleteLyricsScanJob,
  getLyricsScanJobs,
  upsertLyricsScanJob,
} from '../database/lyricsScanQueueQueries';
import type { PersistedLyricsScanJob } from '../database/lyricsScanQueueQueries';
import { lyricaService } from '../services/LyricaService';
import { useSongsStore } from './songsStore';

export type ScanJob = PersistedLyricsScanJob;

interface LyricsScanQueueState {
  /** Record keyed by songId for O(1) lookups */
  queue: Record<string, ScanJob>;
  processing: boolean;
  hydrated: boolean;

  hydrateFromStorage: () => Promise<void>;
  addToQueue: (song: Song, forceSynced?: boolean) => void;
  removeFromQueue: (songId: string) => void;
  processQueue: () => Promise<void>;
  getJobStatus: (songId: string) => ScanJob | undefined;
}

const persistJob = (job: ScanJob) => {
  upsertLyricsScanJob(job).catch((error) => {
    console.error('[ScanQueue] Failed to persist scan job:', error);
  });
};

const deletePersistedJob = (songId: string) => {
  deleteLyricsScanJob(songId).catch((error) => {
    console.error('[ScanQueue] Failed to delete scan job:', error);
  });
};

export const useLyricsScanQueueStore = create<LyricsScanQueueState>((set, get) => {
  const updateJob = (
    songId: string,
    updates: Partial<ScanJob> | ((prev: ScanJob) => Partial<ScanJob>)
  ) => {
    let updatedJob: ScanJob | undefined;

    set((state) => {
      const prev = state.queue[songId];
      if (!prev) return state;

      const newValues = typeof updates === 'function' ? updates(prev) : updates;
      updatedJob = { ...prev, ...newValues };

      return {
        queue: {
          ...state.queue,
          [songId]: updatedJob,
        },
      };
    });

    if (updatedJob) {
      persistJob(updatedJob);
    }
  };

  return {
    queue: {},
    processing: false,
    hydrated: false,

    hydrateFromStorage: async () => {
      if (get().hydrated) return;

      try {
        await deleteCompletedLyricsScanJobs();
        const persistedJobs = await getLyricsScanJobs();
        const restoredQueue = persistedJobs.reduce<Record<string, ScanJob>>((acc, job) => {
          const wasScanning = job.status === 'scanning';
          const restoredJob: ScanJob = {
            ...job,
            status: wasScanning ? 'pending' : job.status,
            log: wasScanning
              ? [...job.log, 'Resuming interrupted scan after app restart...']
              : job.log,
          };

          acc[restoredJob.songId] = restoredJob;

          if (wasScanning) {
            persistJob(restoredJob);
          }

          return acc;
        }, {});

        set((state) => ({
          queue: {
            ...restoredQueue,
            ...state.queue,
          },
          hydrated: true,
        }));

        const hasPendingJobs = Object.values(get().queue).some((job) => job.status === 'pending');
        if (hasPendingJobs && !get().processing) {
          get().processQueue().catch((error) => {
            console.error('[ScanQueue] Failed to resume persisted queue:', error);
          });
        }
      } catch (error) {
        console.error('[ScanQueue] Failed to hydrate scan queue:', error);
        set({ hydrated: true });
      }
    },

    addToQueue: (song: Song, forceSynced?: boolean) => {
      const { queue, processQueue } = get();
      const existing = queue[song.id];

      if (existing) {
        // If failed OR (if it's plain and we want synced)
        const isPlainRetry = forceSynced && existing.resultType === 'plain';

        if (existing.status === 'failed' || isPlainRetry) {
          updateJob(song.id, (prev) => ({
            status: 'pending',
            attempts: 0,
            isForcedSynced: forceSynced,
            log: [
              ...prev.log,
              isPlainRetry ? 'Retrying specifically for synced lyrics...' : 'Retrying...',
            ],
          }));
          if (!get().processing) processQueue();
        }
        return;
      }

      const newJob: ScanJob = {
        songId: song.id,
        title: song.title,
        artist: song.artist || 'Unknown Artist',
        album: song.album,
        duration: song.duration,
        attempts: 0,
        status: 'pending',
        isForcedSynced: forceSynced,
        log: ['Queued'],
      };

      set({ queue: { ...queue, [song.id]: newJob } });
      persistJob(newJob);

      if (!get().processing) {
        processQueue();
      }
    },

    removeFromQueue: (songId: string) => {
      set((state) => {
        const nextQueue = { ...state.queue };
        delete nextQueue[songId];
        return { queue: nextQueue };
      });
      deletePersistedJob(songId);
    },

    getJobStatus: (songId: string) => {
      return get().queue[songId];
    },

    processQueue: async () => {
      if (get().processing) return;
      set({ processing: true });

      try {
        while (true) {
          const { queue } = get();
          const nextJob = Object.values(queue).find((j) => j.status === 'pending');

          if (!nextJob) break;

          updateJob(nextJob.songId, { status: 'scanning' });

          updateJob(nextJob.songId, (prev) => ({
            attempts: prev.attempts + 1,
            log: [...prev.log, 'Searching for lyrics...'],
          }));

          try {
            // Lyrica Logic: Directly follows Synced Slow -> Synced Fast -> Plain
            // If isForcedSynced is true, we skip plain lyrics
            const result = await lyricaService.fetchLyrics(
              nextJob.title,
              nextJob.artist,
              nextJob.isForcedSynced,
              nextJob.duration
            );

            if (!result || !result.lyrics) {
              updateJob(nextJob.songId, (prev) => ({
                status: 'failed',
                log: [
                  ...prev.log,
                  nextJob.isForcedSynced ? 'No synced lyrics found' : 'No lyrics found',
                ],
              }));
              await new Promise((r) => setTimeout(r, 500));
              continue;
            }

            const hasSynced = lyricaService.hasTimestamps(result.lyrics);
            const sourceName = result.source;

            // Parse using Lyrica's parser
            const parsedLyrics = lyricaService.parseLrc(
              result.lyrics,
              result.metadata?.duration || nextJob.duration
            );

            if (parsedLyrics.length === 0) {
              updateJob(nextJob.songId, (prev) => ({
                status: 'failed',
                log: [...prev.log, 'Failed to parse lyrics'],
              }));
              await new Promise((r) => setTimeout(r, 500));
              continue;
            }

            // Save to Song Store
            const currentSong = await useSongsStore.getState().getSong(nextJob.songId);

            if (!currentSong) {
              updateJob(nextJob.songId, (prev) => ({
                status: 'failed',
                log: [...prev.log, 'Song not found in DB'],
              }));
              await new Promise((r) => setTimeout(r, 500));
              continue;
            }

            await useSongsStore.getState().updateSong({
              ...currentSong,
              lyrics: parsedLyrics,
              duration:
                result.metadata?.duration && result.metadata.duration > 0
                  ? result.metadata.duration
                  : currentSong.duration,
              lyricSource: sourceName,
            });

            updateJob(nextJob.songId, (prev) => ({
              status: 'completed',
              resultType: hasSynced ? 'synced' : 'plain',
              log: [...prev.log, `Saved ${parsedLyrics.length} lines (${sourceName})`],
            }));
          } catch (error: unknown) {
            const message = error instanceof Error ? error.message : String(error);
            console.error(`[ScanQueue] Error processing "${nextJob.title}":`, error);
            updateJob(nextJob.songId, (prev) => ({
              status: 'failed',
              log: [...prev.log, `Error: ${message}`],
            }));
          }

          await new Promise((r) => setTimeout(r, 500));
        }
      } catch (e) {
        console.error('[ScanQueue] Queue processor error:', e);
      } finally {
        set({ processing: false });
      }
    },
  };
});
