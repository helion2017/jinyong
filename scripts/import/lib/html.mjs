const NAMED = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  hellip: '…',
  mdash: '—',
  ndash: '–',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  middot: '·',
  times: '×',
};

export function decodeEntities(s) {
  return s.replace(/&(#x?[0-9a-f]+|[a-z][a-z0-9]*);/gi, (whole, body) => {
    if (body[0] === '#') {
      const code =
        body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : whole;
    }
    return NAMED[body.toLowerCase()] ?? whole;
  });
}

const WORD_RE = /[\p{L}\p{N}]/gu;

/** 字数：只统计文字与数字，不含空白与标点 */
export const countWords = (s) => (s.match(WORD_RE) ?? []).length;

function bodyOf(html) {
  const m = /<body\b[^>]*>([\s\S]*?)<\/body>/i.exec(html);
  return m ? m[1] : html;
}

/** 把 HTML 压成纯文本，用于与产出字数做差异比对 */
export function htmlToPlainText(html) {
  return decodeEntities(
    bodyOf(html)
      .replace(/<(script|style|head)\b[\s\S]*?<\/\1>/gi, '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, ''),
  );
}

const SEPARATOR_RE = /^[\s\-—–_=*·~．.。…※§#]{3,}$/;
const WATERMARK_RE = /cnepub|掌上书苑|epubBuilder|www\.|https?:\/\//i;
const PAGE_NUMBER_RE = /^\d{1,4}$/;

const norm = (s) => s.replace(/[\s\u3000]+/g, '').replace(/[“”"‘’']/g, '');

/**
 * HTML → 阅读块数组。只保留文字，丢弃标签、样式、图片与脚本。
 * @returns {{ blocks: Array<{t:'p'|'h3'|'quote',v:string}>, dropped: {separator:number, watermark:number, pageNumber:number, empty:number} }}
 */
export function htmlToBlocks(html) {
  const dropped = { separator: 0, watermark: 0, pageNumber: 0, empty: 0 };

  let s = bodyOf(html)
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|head)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/<h([1-6])\b[^>]*>/gi, '\n\u0001')
    .replace(/<\/h[1-6]>/gi, '\u0002\n')
    .replace(/<blockquote\b[^>]*>/gi, '\n\u0003')
    .replace(/<\/blockquote>/gi, '\u0004\n')
    .replace(/<(p|div|li|tr|section|article|figure|figcaption)\b[^>]*>/gi, '\n')
    .replace(/<\/(p|div|li|tr|section|article|figure|figcaption)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '');

  s = decodeEntities(s);

  const blocks = [];
  for (const rawLine of s.split('\n')) {
    const isHeading = rawLine.includes('\u0001');
    const isQuote = rawLine.includes('\u0003');
    let line = rawLine
      .replace(/[\u0001\u0002\u0003\u0004]/g, '')
      .replace(/[\u00a0\u3000]/g, ' ')
      .replace(/[ \t\u200b\ufeff]+/g, ' ')
      .trim();

    if (!line) {
      dropped.empty += 1;
      continue;
    }
    if (SEPARATOR_RE.test(line)) {
      dropped.separator += 1;
      continue;
    }
    if (WATERMARK_RE.test(line)) {
      dropped.watermark += 1;
      continue;
    }
    if (PAGE_NUMBER_RE.test(line)) {
      dropped.pageNumber += 1;
      continue;
    }

    const type = isHeading ? 'h3' : isQuote ? 'quote' : 'p';
    blocks.push({ t: type, v: line });
  }

  return { blocks, dropped };
}

/** 去掉与章节标题重复的首块（epub 里标题常同时出现在 NCX 和正文 h3/p 中） */
export function stripLeadingTitle(blocks, title) {
  if (!blocks.length) return blocks;
  const first = blocks[0];
  if (first.t === 'p' || first.t === 'h3') {
    if (norm(first.v) === norm(title) || (first.t === 'h3' && norm(title).includes(norm(first.v)))) {
      return blocks.slice(1);
    }
  }
  return blocks;
}

/** 章节类型：正文 / 序 / 后记 / 附录 */
export function classifyLabel(label) {
  if (!label) return 'chapter';
  if (/^附录|^附\s*录|^附记/.test(label)) return 'appendix';
  if (/^后记|^尾声|^跋$/.test(label)) return 'afterword';
  if (/^序|新序|前言|自序|小序|^释名$/.test(label)) return 'preface';
  return 'chapter';
}
