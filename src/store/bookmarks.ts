import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type MarkKind = 'bookmark' | 'highlight';

export interface Mark {
  id: string;
  kind: MarkKind;
  bookId: string;
  bookTitle: string;
  chapterId: string;
  chapterTitle: string;
  /** 段落序号（从 0 开始） */
  blockIndex: number;
  /** 高亮在段落内的起止偏移；段落书签为 0 / 0 */
  start: number;
  end: number;
  /** 摘录文字，用于书签抽屉展示 */
  text: string;
  note: string;
  createdAt: number;
}

export type MarkInput = Omit<Mark, 'id' | 'createdAt' | 'note'> & { note?: string };

interface MarksState {
  marks: Mark[];
  addMark: (input: MarkInput) => string;
  updateNote: (id: string, note: string) => void;
  removeMark: (id: string) => void;
  clearAll: () => void;
}

let sequence = 0;

function createId(): string {
  sequence += 1;
  return `m-${Date.now().toString(36)}-${sequence.toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export const useMarksStore = create<MarksState>()(
  persist(
    (set) => ({
      marks: [],
      addMark: (input) => {
        const id = createId();
        const mark: Mark = {
          ...input,
          id,
          note: input.note ?? '',
          createdAt: Date.now(),
        };
        set((state) => ({ marks: [mark, ...state.marks] }));
        return id;
      },
      updateNote: (id, note) =>
        set((state) => ({
          marks: state.marks.map((mark) => (mark.id === id ? { ...mark, note } : mark)),
        })),
      removeMark: (id) => set((state) => ({ marks: state.marks.filter((mark) => mark.id !== id) })),
      clearAll: () => set({ marks: [] }),
    }),
    {
      name: 'jinyong:marks',
      version: 1,
    },
  ),
);

export function exportMarks(marks: Mark[]): void {
  const payload = {
    version: 1,
    exportedAt: new Date().toISOString(),
    marks,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const stamp = new Date().toISOString().slice(0, 10);
  link.href = url;
  link.download = `jinyong-marks-${stamp}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function readerHrefFor(mark: Pick<Mark, 'bookId' | 'chapterId' | 'blockIndex'>): string {
  return `/read/${mark.bookId}/${mark.chapterId}?p=${mark.blockIndex}`;
}
