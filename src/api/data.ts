import { getDataKey } from '../store/auth';
import { fetchEncryptedJson } from '../lib/crypto';
import type { BookMeta, Catalog, ChapterDetail } from '../types';

/**
 * 正文、目录与书籍元数据在构建时加密为 *.enc，
 * 这里按原逻辑取用：解密用当前会话密钥，未解锁时直接报错。
 */
function fetchJson<T>(path: string): Promise<T> {
  return fetchEncryptedJson<T>(path, getDataKey());
}

let catalogPromise: Promise<Catalog> | null = null;

export function getCatalog(): Promise<Catalog> {
  catalogPromise ??= fetchJson<Catalog>('catalog.json');
  return catalogPromise;
}

const metaCache = new Map<string, Promise<BookMeta>>();

export function getBookMeta(bookId: string): Promise<BookMeta> {
  let promise = metaCache.get(bookId);
  if (!promise) {
    promise = fetchJson<BookMeta>(`books/${bookId}/meta.json`);
    metaCache.set(bookId, promise);
  }
  return promise;
}

// 单章最大约 123KB，缓存上限控制在最近若干章，避免长时间阅读占满内存
const CHAPTER_CACHE_LIMIT = 12;
const chapterCache = new Map<string, Promise<ChapterDetail>>();

export function getChapter(bookId: string, chapterId: string): Promise<ChapterDetail> {
  const key = `${bookId}/${chapterId}`;
  const cached = chapterCache.get(key);
  if (cached) {
    chapterCache.delete(key);
    chapterCache.set(key, cached);
    return cached;
  }
  const promise = fetchJson<ChapterDetail>(`books/${bookId}/chapters/${chapterId}.json`);
  chapterCache.set(key, promise);
  if (chapterCache.size > CHAPTER_CACHE_LIMIT) {
    const oldest = chapterCache.keys().next().value;
    if (oldest) chapterCache.delete(oldest);
  }
  promise.catch(() => chapterCache.delete(key));
  return promise;
}

/**
 * 预取下一章：命中缓存时零成本，失败静默。
 * 用户开启省流量模式时不预取，避免白白消耗流量。
 */
export function prefetchChapter(bookId: string, chapterId: string): void {
  const connection = (
    navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }
  ).connection;
  if (connection?.saveData) return;
  // 2G 级别网络下预取只会和当前章节抢带宽
  if (connection?.effectiveType && /2g$/.test(connection.effectiveType)) return;
  getChapter(bookId, chapterId).catch(() => {
    /* 预取失败由切换章节时的正式请求负责提示 */
  });
}

