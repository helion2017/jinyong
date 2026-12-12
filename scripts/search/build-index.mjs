import fs from 'node:fs/promises';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

/**
 * 构建站内搜索索引：
 * 1. data/search/meta.json          —— 书名 / 篇名的小型元数据索引，命令面板默认检索
 * 2. data/search/books/<id>.json.gz —— 单书正文分片索引，中文 bigram 倒排 + 段落文本（gzip）
 *
 * 前端首次检索某本书时按需下载分片、解压后写入 IndexedDB，之后离线复用。
 * 分片中的倒排表与段落长度都用变长整数 + base64 编码，减少下载体积。
 */

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const DATA_DIR = path.join(ROOT, 'data');
const OUT_DIR = path.join(DATA_DIR, 'search');
const OUT_BOOKS_DIR = path.join(OUT_DIR, 'books');
const SHARD_VERSION = 2;
const META_VERSION = 1;
const CJK_RE = /[\u3400-\u4dbf\u4e00-\u9fff]/u;

function toBase64(bytes) {
  return Buffer.from(bytes).toString('base64');
}

/** 差值编码，用于递增的段落 id 列表 */
function encodeVarints(values) {
  const bytes = [];
  let prev = 0;
  for (const value of values) {
    let delta = value - prev;
    prev = value;
    while (delta >= 0x80) {
      bytes.push((delta & 0x7f) | 0x80);
      delta = Math.floor(delta / 0x80);
    }
    bytes.push(delta);
  }
  return toBase64(bytes);
}

/** 普通变长整数编码，用于段落长度等无序数值 */
function encodeUnsigned(values) {
  const bytes = [];
  for (const value of values) {
    let rest = value;
    while (rest >= 0x80) {
      bytes.push((rest & 0x7f) | 0x80);
      rest = Math.floor(rest / 0x80);
    }
    bytes.push(rest);
  }
  return toBase64(bytes);
}

function normalizeText(value) {
  return String(value ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function gramsOf(text) {
  const grams = [];
  const chars = [...text];
  let prevCjk = false;
  let prevChar = '';
  for (const char of chars) {
    const isCjk = CJK_RE.test(char);
    if (isCjk && prevCjk) grams.push(prevChar + char);
    prevCjk = isCjk;
    prevChar = char;
  }
  return grams;
}

async function readJson(file) {
  return JSON.parse(await fs.readFile(file, 'utf8'));
}

async function buildShard(book) {
  const chapterIds = [];
  const chapterTitles = [];
  const chapterStarts = [];
  const lengths = [];
  const texts = [];
  const postings = new Map();
  let paraId = 0;

  for (const chapterSummary of book.chapters) {
    const file = path.join(DATA_DIR, 'books', book.id, 'chapters', `${chapterSummary.id}.json`);
    const chapter = await readJson(file);
    chapterIds.push(chapter.id);
    chapterTitles.push(chapter.title);
    chapterStarts.push(paraId);

    for (const block of chapter.blocks ?? []) {
      const text = normalizeText(block.v);
      lengths.push(text.length);
      texts.push(text);
      if (text.length >= 2) {
        const seen = new Set();
        for (const gram of gramsOf(text)) {
          if (seen.has(gram)) continue;
          seen.add(gram);
          let list = postings.get(gram);
          if (!list) {
            list = [];
            postings.set(gram, list);
          }
          list.push(paraId);
        }
      }
      paraId += 1;
    }
  }

  const grams = {};
  for (const [gram, list] of postings) grams[gram] = encodeVarints(list);

  const shard = {
    v: SHARD_VERSION,
    bookId: book.id,
    bookTitle: book.title,
    generatedAt: new Date().toISOString(),
    chapterIds,
    chapterTitles,
    chapterStarts,
    lengths: encodeUnsigned(lengths),
    texts: texts.join(''),
    grams,
  };

  const json = JSON.stringify(shard);
  const gzip = gzipSync(Buffer.from(json, 'utf8'), { level: 9 });
  await fs.writeFile(path.join(OUT_BOOKS_DIR, `${book.id}.json.gz`), gzip);
  const gramCount = postings.size;
  postings.clear();
  return {
    id: book.id,
    title: book.title,
    paragraphs: paraId,
    grams: gramCount,
    bytes: Buffer.byteLength(json),
    gzipBytes: gzip.length,
  };
}

async function main() {
  const catalogFile = path.join(DATA_DIR, 'catalog.json');
  const catalog = await readJson(catalogFile);
  await fs.rm(OUT_DIR, { recursive: true, force: true });
  await fs.mkdir(OUT_BOOKS_DIR, { recursive: true });

  const meta = {
    v: META_VERSION,
    generatedAt: new Date().toISOString(),
    books: [],
  };

  const rows = [];
  for (const author of catalog.authors) {
    for (const book of author.books) {
      meta.books.push({
        id: book.id,
        title: book.title,
        authorId: author.id,
        authorName: author.name,
        chapters: book.chapters.map((chapter) => [chapter.id, chapter.title]),
      });
      const row = await buildShard(book);
      rows.push(row);
      console.log(
        `  ${row.id.padEnd(22)} ${row.title.padEnd(10)} 段 ${String(row.paragraphs).padStart(6)}  词条 ${String(row.grams).padStart(7)}  分片 ${(row.gzipBytes / 1024 / 1024).toFixed(2)} MB（原始 ${(row.bytes / 1024 / 1024).toFixed(2)} MB）`,
      );
    }
  }

  await fs.writeFile(path.join(OUT_DIR, 'meta.json'), JSON.stringify(meta), 'utf8');

  const totalBytes = rows.reduce((sum, row) => sum + row.gzipBytes, 0);
  const metaBytes = Buffer.byteLength(JSON.stringify(meta));
  console.log(
    `\n完成：${rows.length} 部分片 / ${(totalBytes / 1024 / 1024).toFixed(2)} MB（gzip），元数据索引 ${(metaBytes / 1024).toFixed(1)} KB`,
  );
  const largest = rows.reduce((max, row) => (row.gzipBytes > max.gzipBytes ? row : max), rows[0]);
  if (largest) console.log(`最大分片：${largest.title} ${(largest.gzipBytes / 1024 / 1024).toFixed(2)} MB`);
}

main().catch((error) => {
  console.error(`索引构建失败：${error.message}`);
  process.exitCode = 1;
});
