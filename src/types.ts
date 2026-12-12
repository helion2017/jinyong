export type ChapterKind = 'preface' | 'chapter' | 'appendix' | 'other';

export interface ChapterSummary {
  id: string;
  title: string;
  kind: ChapterKind | string;
  words: number;
  path: string;
}

export interface BookSummary {
  id: string;
  title: string;
  year: number;
  yearText: string;
  groupId: string;
  seriesOrder: number;
  description: string;
  wordCount: number;
  chapterCount: number;
  chapters: ChapterSummary[];
}

export interface BookGroup {
  id: string;
  name: string;
  bookIds: string[];
}

export interface Author {
  id: string;
  name: string;
  bio: string;
  groups: BookGroup[];
  books: BookSummary[];
}

export interface Catalog {
  version: number;
  generatedAt: string;
  stats: {
    authors: number;
    books: number;
    chapters: number;
    words: number;
  };
  authors: Author[];
}

export interface BookMeta extends BookSummary {
  authorId: string;
  authorName: string;
  prevBookId: string | null;
  nextBookId: string | null;
}

export interface TextBlock {
  t: 'p' | string;
  v: string;
}

export interface ChapterDetail {
  bookId: string;
  id: string;
  title: string;
  kind: ChapterKind | string;
  words: number;
  blocks: TextBlock[];
}
