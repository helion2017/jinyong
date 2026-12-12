import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export interface ReadingPosition {
  chapterId: string;
  /** 章节内的滚动进度：0 为章首，1 为章末 */
  ratio: number;
  updatedAt: number;
}

interface ProgressState {
  positions: Record<string, ReadingPosition>;
  savePosition: (bookId: string, chapterId: string, ratio: number) => void;
  clearPosition: (bookId: string) => void;
}

export const useProgressStore = create<ProgressState>()(
  persist(
    (set) => ({
      positions: {},
      savePosition: (bookId, chapterId, ratio) =>
        set((state) => ({
          positions: {
            ...state.positions,
            [bookId]: { chapterId, ratio, updatedAt: Date.now() },
          },
        })),
      clearPosition: (bookId) =>
        set((state) => {
          const next = { ...state.positions };
          delete next[bookId];
          return { positions: next };
        }),
    }),
    {
      name: 'jinyong:positions',
      version: 1,
    },
  ),
);
