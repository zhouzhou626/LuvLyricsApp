import { create } from 'zustand';
import { UnifiedSong } from '../types/song';
import { downloadManager } from '../services/DownloadManager';
import {
  deleteCompletedDownloadJobs,
  deleteDownloadJob,
  getDownloadJobs,
  reconcileRestoredDownloadJob,
  upsertDownloadJob,
} from '../database/downloadQueueQueries';
import type { PersistedDownloadQueueItem } from '../database/downloadQueueQueries';

export type QueueItem = PersistedDownloadQueueItem;

interface DownloadQueueStore {
  queue: QueueItem[];
  isProcessing: boolean;
  hydrated: boolean;

  hydrateFromStorage: () => Promise<void>;
  addToQueue: (songs: UnifiedSong[], targetPlaylistId?: string, sortOrders?: number[]) => void;
  updateItem: (id: string, updates: Partial<QueueItem>) => void;
  removeItem: (id: string) => void;
  clearCompleted: () => void;
  setProcessing: (isProcessing: boolean) => void;

  pauseItem: (id: string) => void;
  resumeItem: (id: string) => void;
  retryItem: (id: string) => void;
}

const persistItem = (item: QueueItem) => {
  upsertDownloadJob(item).catch((error) => {
    console.error('[DownloadQueue] Failed to persist queue item:', error);
  });
};

const deletePersistedItem = (id: string) => {
  deleteDownloadJob(id).catch((error) => {
    console.error('[DownloadQueue] Failed to delete queue item:', error);
  });
};

export const useDownloadQueueStore = create<DownloadQueueStore>((set, get) => {
  const updateQueueItem = (id: string, updates: Partial<QueueItem>) => {
    let updatedItem: QueueItem | undefined;

    set((state) => {
      const queue = state.queue.map((item) => {
        if (item.id !== id) return item;
        updatedItem = { ...item, ...updates };
        return updatedItem;
      });

      return { queue };
    });

    if (updatedItem) {
      persistItem(updatedItem);
    }
  };

  return {
    queue: [],
    isProcessing: false,
    hydrated: false,

    hydrateFromStorage: async () => {
      if (get().hydrated) return;

      try {
        await deleteCompletedDownloadJobs(7);
        const persistedItems = await getDownloadJobs();
        const restoredItems = persistedItems.map((item) => {
          const restored = reconcileRestoredDownloadJob(item);

          if (restored !== item) {
            persistItem(restored);
          }

          return restored;
        });

        set((state) => {
          const currentIds = new Set(state.queue.map((item) => item.id));
          return {
            queue: [
              ...restoredItems.filter((item) => !currentIds.has(item.id)),
              ...state.queue,
            ],
            hydrated: true,
          };
        });
      } catch (error) {
        console.error('[DownloadQueue] Failed to hydrate queue:', error);
        set({ hydrated: true });
      }
    },

    addToQueue: (songs: UnifiedSong[], targetPlaylistId?: string, sortOrders?: number[]) => {
      let newItems: QueueItem[] = [];

      set((state) => {
        // Filter out duplicates
        newItems = songs
          .filter((s) => !state.queue.find((q) => q.id === s.id))
          .map((s, index) => ({
            id: s.id,
            song: s,
            status: 'pending' as const,
            progress: 0,
            stageStatus: 'Waiting...',
            targetPlaylistId, // Add playlist ID if provided
            sortOrder: sortOrders ? sortOrders[index] : undefined,
          }));

        return {
          queue: [...state.queue, ...newItems],
        };
      });

      newItems.forEach(persistItem);
    },

    updateItem: updateQueueItem,

    removeItem: (id: string) => {
      set((state) => ({
        queue: state.queue.filter((item) => item.id !== id),
      }));
      deletePersistedItem(id);
    },

    clearCompleted: () => {
      set((state) => ({
        queue: state.queue.filter((item) => item.status !== 'completed'),
      }));

      deleteCompletedDownloadJobs().catch((error) => {
        console.error('[DownloadQueue] Failed to clear completed jobs:', error);
      });
    },

    setProcessing: (isProcessing: boolean) => set({ isProcessing }),

    pauseItem: (id: string) => {
      downloadManager.pauseDownload(id);
      updateQueueItem(id, {
        status: 'paused',
        stageStatus: 'Paused',
      });
    },

    resumeItem: (id: string) => {
      downloadManager.resumeDownload(id);
      updateQueueItem(id, {
        status: 'pending',
        stageStatus: 'Resuming...',
        error: undefined,
      });
    },

    retryItem: (id: string) => {
      updateQueueItem(id, {
        status: 'pending',
        progress: 0,
        stageStatus: 'Retrying...',
        error: undefined,
      });
    },
  };
});
