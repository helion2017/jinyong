import type { BookSummary, ChapterSummary } from '../types';
import type { ReadingPosition } from '../store/progress';

export function findChapterIndex(book: Pick<BookSummary, 'chapters'>, chapterId: string): number {
  return book.chapters.findIndex((chapter) => chapter.id === chapterId);
}

export function wordsBefore(book: Pick<BookSummary, 'chapters'>, index: number): number {
  let total = 0;
  for (let i = 0; i < index && i < book.chapters.length; i += 1) {
    total += book.chapters[i].words;
  }
  return total;
}

export function totalWords(book: Pick<BookSummary, 'chapters' | 'wordCount'>): number {
  if (book.wordCount > 0) return book.wordCount;
  return book.chapters.reduce((sum, chapter) => sum + chapter.words, 0);
}

/** 按字数加权的全书进度；没有阅读记录时返回 null */
export function bookProgress(
  book: Pick<BookSummary, 'chapters' | 'wordCount'>,
  position: ReadingPosition | undefined,
): number | null {
  if (!position) return null;
  const index = findChapterIndex(book, position.chapterId);
  if (index < 0) return null;
  const total = totalWords(book) || 1;
  const ratio = Math.min(1, Math.max(0, position.ratio));
  const read = wordsBefore(book, index) + book.chapters[index].words * ratio;
  return Math.min(1, Math.max(0, read / total));
}

/** 打开作品时应该跳到的章节 */
export function resumeChapter(
  book: Pick<BookSummary, 'chapters'>,
  position: ReadingPosition | undefined,
): ChapterSummary | undefined {
  if (!position) return book.chapters[0];
  return book.chapters.find((chapter) => chapter.id === position.chapterId) ?? book.chapters[0];
}

export function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}
