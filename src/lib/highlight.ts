export interface MarkRange {
  start: number;
  end: number;
}

export interface TextSegment {
  text: string;
  /** 正文检索命中 */
  hit: boolean;
  /** 本地保存的高亮 */
  mark: boolean;
}

/** 找出 query 在 text 中的所有命中区间（英文不区分大小写，中文等价于精确匹配） */
export function findMatches(text: string, query: string): MarkRange[] {
  const needle = query.trim();
  if (!needle || !text) return [];
  const haystack = text.toLowerCase();
  const lowered = needle.toLowerCase();
  const ranges: MarkRange[] = [];
  let from = 0;
  while (from <= haystack.length) {
    const index = haystack.indexOf(lowered, from);
    if (index === -1) break;
    ranges.push({ start: index, end: index + lowered.length });
    from = index + lowered.length;
  }
  return ranges;
}

export function countMatches(text: string, query: string): number {
  return findMatches(text, query).length;
}

/** 把段落切成普通 / 命中 / 高亮三类片段，重叠时优先合并标记 */
export function buildSegments(
  text: string,
  queryRanges: MarkRange[],
  highlightRanges: MarkRange[] = [],
): TextSegment[] {
  if (!text) return [];
  if (!queryRanges.length && !highlightRanges.length) {
    return [{ text, hit: false, mark: false }];
  }
  const flags = new Uint8Array(text.length);
  for (const range of queryRanges) {
    const start = Math.max(0, range.start);
    const end = Math.min(text.length, range.end);
    for (let i = start; i < end; i += 1) flags[i] |= 1;
  }
  for (const range of highlightRanges) {
    const start = Math.max(0, range.start);
    const end = Math.min(text.length, range.end);
    for (let i = start; i < end; i += 1) flags[i] |= 2;
  }

  const segments: TextSegment[] = [];
  let start = 0;
  for (let i = 1; i <= text.length; i += 1) {
    if (i === text.length || flags[i] !== flags[start]) {
      segments.push({
        text: text.slice(start, i),
        hit: (flags[start] & 1) !== 0,
        mark: (flags[start] & 2) !== 0,
      });
      start = i;
    }
  }
  return segments;
}

export interface SnippetSegment {
  text: string;
  hit: boolean;
}

/** 以首个命中为中心截取上下文片段，用于命令面板的结果预览 */
export function buildSnippet(text: string, query: string, before = 26, after = 52): SnippetSegment[] {
  const matches = findMatches(text, query);
  if (!matches.length) return [];
  const first = matches[0];
  const start = Math.max(0, first.start - before);
  const end = Math.min(text.length, first.end + after);
  const windowText = text.slice(start, end);
  const offset = start;
  const segments: SnippetSegment[] = [];
  if (start > 0) segments.push({ text: '…', hit: false });

  const ranges = matches
    .map((range) => ({ start: Math.max(0, range.start - offset), end: Math.min(windowText.length, range.end - offset) }))
    .filter((range) => range.end > range.start && range.start < windowText.length);

  let cursor = 0;
  for (const range of ranges) {
    if (range.start > cursor) segments.push({ text: windowText.slice(cursor, range.start), hit: false });
    segments.push({ text: windowText.slice(range.start, range.end), hit: true });
    cursor = range.end;
  }
  if (cursor < windowText.length) segments.push({ text: windowText.slice(cursor), hit: false });
  if (end < text.length) segments.push({ text: '…', hit: false });
  return segments;
}
