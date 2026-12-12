import { idbGet, idbSet } from './idb';
import { buildSnippet, findMatches, type SnippetSegment } from './highlight';
import { fetchEncryptedGzipJson, fetchEncryptedJson } from './crypto';
import { getDataKey } from '../store/auth';

const SHARD_VERSION = 2;
const CJK_RE = /[\u3400-\u4dbf\u4e00-\u9fff]/u;
/** 单次检索最多验证的候选段落，避免极端常见词拖慢主线程 */
const MAX_CANDIDATES = 30000;
const DEFAULT_HIT_LIMIT = 80;

export interface SearchMetaBook {
  id: string;
  title: string;
  authorId: string;
  authorName: string;
  chapters: [string, string][];
}

export interface SearchMeta {
  v: number;
  generatedAt: string;
  books: SearchMetaBook[];
}

interface SearchShard {
  v: number;
  bookId: string;
  bookTitle: string;
  chapterIds: string[];
  chapterTitles: string[];
  chapterStarts: number[];
  lengths: string;
  texts: string;
  grams: Record<string, string>;
}

export interface LoadedShard {
  bookId: string;
  bookTitle: string;
  chapterIds: string[];
  chapterTitles: string[];
  chapterStarts: number[];
  starts: Uint32Array;
  lengths: Uint32Array;
  texts: string;
  fromCache: boolean;
  grams: Map<string, string>;
  postings: Map<string, Uint32Array>;
}

export interface BodyHit {
  bookId: string;
  bookTitle: string;
  chapterId: string;
  chapterTitle: string;
  chapterIndex: number;
  blockIndex: number;
  paraId: number;
  snippet: SnippetSegment[];
  count: number;
}

export interface BodySearchResult {
  bookId: string;
  bookTitle: string;
  query: string;
  hits: BodyHit[];
  /** 全书命中次数 */
  hitCount: number;
  /** 命中的段落数 */
  paragraphCount: number;
  truncated: boolean;
}

let metaPromise: Promise<SearchMeta> | null = null;

export function getSearchMeta(): Promise<SearchMeta> {
  metaPromise ??= (async () =>
    fetchEncryptedJson<SearchMeta>('search/meta.json', getDataKey()))();
  return metaPromise;
}

const shardCache = new Map<string, Promise<LoadedShard>>();

export function loadShard(bookId: string): Promise<LoadedShard> {
  let promise = shardCache.get(bookId);
  if (!promise) {
    promise = fetchShard(bookId).catch((error: unknown) => {
      shardCache.delete(bookId);
      throw error;
    });
    shardCache.set(bookId, promise);
  }
  return promise;
}

async function fetchShard(bookId: string): Promise<LoadedShard> {
  const key = `shard:${bookId}:${SHARD_VERSION}`;
  const cached = await idbGet<SearchShard>(key);
  let shard: SearchShard | null = cached && cached.v === SHARD_VERSION ? cached : null;
  const fromCache = shard !== null;

  if (!shard) {
    // 分片在构建时先 gzip 再 AES-GCM 加密，这里解密后自行解压
    shard = await fetchEncryptedGzipJson<SearchShard>(`search/books/${bookId}.json.gz`, getDataKey());
    if (shard.v !== SHARD_VERSION) throw new Error('正文索引版本不匹配，请重新构建');
    await idbSet(key, shard);
  }

  const lengths = decodeVarints(shard.lengths);
  const starts = new Uint32Array(lengths.length);
  let offset = 0;
  for (let i = 0; i < lengths.length; i += 1) {
    starts[i] = offset;
    offset += lengths[i];
  }

  return {
    bookId: shard.bookId,
    bookTitle: shard.bookTitle,
    chapterIds: shard.chapterIds,
    chapterTitles: shard.chapterTitles,
    chapterStarts: shard.chapterStarts,
    starts,
    lengths,
    texts: shard.texts,
    fromCache,
    grams: new Map(Object.entries(shard.grams)),
    postings: new Map(),
  };
}

/** 变长整数编码（先做差分）解码，返回原始数值序列 */
function decodeVarints(base64: string): Uint32Array {  const binary = atob(base64);
  const values: number[] = [];
  let value = 0;
  let shift = 0;
  for (let i = 0; i < binary.length; i += 1) {
    const byte = binary.charCodeAt(i);
    value += (byte & 0x7f) * 2 ** shift;
    if (byte & 0x80) {
      shift += 7;
    } else {
      values.push(value);
      value = 0;
      shift = 0;
    }
  }
  return Uint32Array.from(values);
}

function decodePostings(loaded: LoadedShard, gram: string): Uint32Array | null {
  const cached = loaded.postings.get(gram);
  if (cached) return cached;
  const encoded = loaded.grams.get(gram);
  if (!encoded) return null;
  const deltas = decodeVarints(encoded);
  const ids = new Uint32Array(deltas.length);
  let previous = 0;
  for (let i = 0; i < deltas.length; i += 1) {
    previous += deltas[i];
    ids[i] = previous;
  }
  loaded.postings.set(gram, ids);
  return ids;
}

function paragraphText(loaded: LoadedShard, paraId: number): string {
  return loaded.texts.slice(loaded.starts[paraId], loaded.starts[paraId] + loaded.lengths[paraId]);
}

function paragraphAtOffset(loaded: LoadedShard, offset: number): number | null {
  const starts = loaded.starts;
  let low = 0;
  let high = starts.length - 1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    const start = starts[mid];
    if (offset < start) high = mid - 1;
    else if (offset >= start + loaded.lengths[mid]) low = mid + 1;
    else return mid;
  }
  return null;
}

function chapterOfParagraph(loaded: LoadedShard, paraId: number): number {
  const starts = loaded.chapterStarts;
  let low = 0;
  let high = starts.length - 1;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if (starts[mid] <= paraId) low = mid;
    else high = mid - 1;
  }
  return low;
}

function isCjk(char: string): boolean {
  return CJK_RE.test(char);
}

function queryGrams(query: string): string[] {
  const chars = [...query];
  if (chars.length < 2) return [];
  const grams = new Set<string>();
  for (let i = 0; i < chars.length - 1; i += 1) {
    if (isCjk(chars[i]) && isCjk(chars[i + 1])) grams.add(chars[i] + chars[i + 1]);
  }
  return [...grams];
}

function intersectSorted(left: Uint32Array, right: Uint32Array): Uint32Array {
  const limit = Math.min(left.length, right.length);
  const output = new Uint32Array(limit);
  let i = 0;
  let j = 0;
  let size = 0;
  while (i < left.length && j < right.length) {
    if (left[i] === right[j]) {
      output[size] = left[i];
      size += 1;
      i += 1;
      j += 1;
    } else if (left[i] < right[j]) {
      i += 1;
    } else {
      j += 1;
    }
  }
  return output.subarray(0, size);
}

function candidateParagraphs(loaded: LoadedShard, query: string): Uint32Array {
  const grams = queryGrams(query);
  if (grams.length) {
    const lists: Uint32Array[] = [];
    for (const gram of grams) {
      const list = decodePostings(loaded, gram);
      // 缺少任一 bigram 就不可能包含完整查询串
      if (!list) return new Uint32Array(0);
      lists.push(list);
    }
    lists.sort((a, b) => a.length - b.length);
    let result = lists[0];
    for (let i = 1; i < lists.length && result.length; i += 1) {
      result = intersectSorted(result, lists[i]);
    }
    return result;
  }

  // 单字或非中文查询退化为线性扫描
  const needle = query.toLowerCase();
  const haystack = loaded.texts.toLowerCase();
  const ids: number[] = [];
  let from = 0;
  while (ids.length < MAX_CANDIDATES) {
    const index = haystack.indexOf(needle, from);
    if (index === -1) break;
    const paraId = paragraphAtOffset(loaded, index);
    if (paraId !== null && (ids.length === 0 || ids[ids.length - 1] !== paraId)) ids.push(paraId);
    from = index + needle.length;
  }
  return Uint32Array.from(ids);
}

export async function searchBookBody(
  bookId: string,
  query: string,
  limit = DEFAULT_HIT_LIMIT,
): Promise<BodySearchResult> {
  const keyword = query.trim();
  const loaded = await loadShard(bookId);
  const empty: BodySearchResult = {
    bookId,
    bookTitle: loaded.bookTitle,
    query: keyword,
    hits: [],
    hitCount: 0,
    paragraphCount: 0,
    truncated: false,
  };
  if (!keyword) return empty;

  const candidates = candidateParagraphs(loaded, keyword);
  const hits: BodyHit[] = [];
  let hitCount = 0;
  let paragraphCount = 0;
  const scanLimit = Math.min(candidates.length, MAX_CANDIDATES);

  for (let i = 0; i < scanLimit; i += 1) {
    const paraId = candidates[i];
    const text = paragraphText(loaded, paraId);
    const matches = findMatches(text, keyword);
    if (!matches.length) continue;
    hitCount += matches.length;
    paragraphCount += 1;
    if (hits.length < limit) {
      const chapterIndex = chapterOfParagraph(loaded, paraId);
      hits.push({
        bookId,
        bookTitle: loaded.bookTitle,
        chapterId: loaded.chapterIds[chapterIndex],
        chapterTitle: loaded.chapterTitles[chapterIndex],
        chapterIndex,
        blockIndex: paraId - loaded.chapterStarts[chapterIndex],
        paraId,
        snippet: buildSnippet(text, keyword),
        count: matches.length,
      });
    }
  }

  return {
    bookId,
    bookTitle: loaded.bookTitle,
    query: keyword,
    hits,
    hitCount,
    paragraphCount,
    truncated: scanLimit < candidates.length || paragraphCount > hits.length,
  };
}
