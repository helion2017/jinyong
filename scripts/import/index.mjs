import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { loadEpub } from './lib/epub.mjs';
import { htmlToBlocks, htmlToPlainText, stripLeadingTitle, classifyLabel, countWords } from './lib/html.mjs';
import { parseTxt, countWords as countTxtWords } from './lib/txt.mjs';
import {
  AUTHOR,
  GROUPS,
  SOURCES,
  LUXUN_AUTHOR,
  LUXUN_GROUPS,
  LUXUN_SOURCES,
} from './config.mjs';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const DATA_DIR = path.join(ROOT, 'data');
const ANOMALY_SHORT = 500;
const ANOMALY_LONG = 30000;
const TXT_ANOMALY_SHORT = 200;
const TXT_ANOMALY_LONG = 25000;
const DIFF_TOLERANCE = 0.02;

const AUTHORS = [
  { author: AUTHOR, groups: GROUPS },
  { author: LUXUN_AUTHOR, groups: LUXUN_GROUPS },
];

const isCover = (section) =>
  section.label === '封面' || /cover/i.test(section.href) || (!section.label && section.html.length < 2000);

function splitWorks(sections, works) {
  const usable = sections.filter((s) => !isCover(s));
  if (!usable.length) throw new Error('epub 中没有正文条目');

  const starts = [0];
  for (let i = 1; i < works.length; i += 1) {
    const { title, startNav } = works[i];
    const idx = usable.findIndex((s, j) => j > starts[i - 1] && s.label === startNav);
    if (idx === -1) {
      throw new Error(`在目录中找不到作品《${title}》的起始条目：“${startNav}”`);
    }
    starts.push(idx);
  }

  return works.map((work, i) => ({
    work,
    sections: usable.slice(starts[i], starts[i + 1] ?? usable.length),
  }));
}

function buildBook(work, rawSections) {
  const chapters = [];
  const anomalies = [];
  const usedTitles = new Map();
  let sourceWords = 0;
  let removedTitleWords = 0;
  let droppedTotal = { separator: 0, watermark: 0, pageNumber: 0, empty: 0 };

  const sections = rawSections.filter((s) => {
    const text = htmlToPlainText(s.html);
    const words = countWords(text);
    // 只有书名、没有正文的扉页（如合集里的《白马啸西风》）不作为章节
    return !(words < 40 && s.label === work.title);
  });

  sections.forEach((section, index) => {
    const label = section.label || `${work.title} 第 ${index + 1} 节`;
    const sourceText = htmlToPlainText(section.html);
    const srcWords = countWords(sourceText);
    sourceWords += srcWords;

    const { blocks, dropped } = htmlToBlocks(section.html);
    const cleaned = stripLeadingTitle(blocks, label);
    const blockWords = blocks.reduce((sum, b) => sum + countWords(b.v), 0);
    const outWords = cleaned.reduce((sum, b) => sum + countWords(b.v), 0);
    removedTitleWords += blockWords - outWords;
    for (const k of Object.keys(droppedTotal)) droppedTotal[k] += dropped[k];

    const id = String(chapters.length + 1).padStart(3, '0');
    const kind = classifyLabel(label);
    const chapter = { id, title: label, kind, words: outWords, blocks: cleaned };
    chapters.push(chapter);

    if (usedTitles.has(label)) {
      anomalies.push({ chapterId: id, title: label, type: '标题重复', detail: `与 ${usedTitles.get(label)} 重名` });
    } else {
      usedTitles.set(label, id);
    }
    if (!cleaned.length) {
      anomalies.push({ chapterId: id, title: label, type: '空章', detail: '清洗后没有任何段落' });
    }
    if (outWords > 0 && outWords < ANOMALY_SHORT) {
      anomalies.push({ chapterId: id, title: label, type: '短章', detail: `${outWords} 字` });
    }
    if (outWords > ANOMALY_LONG) {
      anomalies.push({
        chapterId: id,
        title: label,
        type: '超长章',
        detail: `${outWords} 字，源文件未提供内部分节，按单章保留，前端需分块渲染`,
      });
    }
    if (srcWords > 0 && Math.abs(outWords - srcWords) / srcWords > DIFF_TOLERANCE) {
      anomalies.push({
        chapterId: id,
        title: label,
        type: '字数偏差',
        detail: `源 ${srcWords} / 产出 ${outWords}`,
      });
    }
    if (dropped.watermark) {
      anomalies.push({ chapterId: id, title: label, type: '剔除水印行', detail: `${dropped.watermark} 行` });
    }
  });

  const wordCount = chapters.reduce((sum, c) => sum + c.words, 0);
  const diff = sourceWords - wordCount;

  if (chapters.length === 1 && wordCount >= 20000) {
    anomalies.push({
      chapterId: chapters[0].id,
      title: chapters[0].title,
      type: '整篇单章',
      detail: `${wordCount} 字，源文件未分节，按整篇单章保留，前端需分块渲染`,
    });
  }

  return {
    book: {
      id: work.id,
      title: work.title,
      authorId: AUTHOR.id,
      authorName: AUTHOR.name,
      groupId: work.groupId,
      seriesOrder: work.seriesOrder,
      year: work.year,
      yearText: work.yearText,
      description: work.description,
      wordCount,
      chapterCount: chapters.length,
      chapters,
    },
    anomalies,
    stats: {
      sourceWords,
      outWords: wordCount,
      diff,
      removedTitleWords,
      diffRate: sourceWords ? Math.abs(diff) / sourceWords : 0,
      dropped: droppedTotal,
      spineSections: rawSections.length,
      droppedTitlePages: rawSections.length - sections.length,
    },
  };
}

const CJK_COUNT_RE = /[\u3400-\u4dbf\u4e00-\u9fff]/gu;
const countCjk = (s) => (s.match(CJK_COUNT_RE) ?? []).length;

/** 鲁迅 txt：按篇切分，篇即章节 */
function buildLuxunBook(source, text) {
  const parsed = parseTxt(text, { count: source.count, mustInclude: source.mustInclude });
  const chapters = [];
  const anomalies = [];
  const usedTitles = new Map();
  const sourceWords = countTxtWords(text);
  const sourceCjk = countCjk(text);

  // 部分旧文本的篇序被打乱，按初版篇目重排；未匹配的篇目保持源顺序排在末尾
  let pieces = parsed.pieces;
  if (source.order) {
    const rankOf = (p) => {
      const idx = source.order.findIndex((t) => p.title === t || p.title.startsWith(t));
      if (idx === -1) anomalies.push({ chapterId: '-', title: p.title, type: '篇序未匹配', detail: '未在初版篇目中匹配到' });
      return idx === -1 ? source.order.length : idx;
    };
    pieces = pieces
      .map((p, i) => ({ p, i, rank: rankOf(p) }))
      .sort((a, b) => a.rank - b.rank || a.i - b.i)
      .map((x) => x.p);
  }

  pieces.forEach((piece, index) => {
    const id = String(index + 1).padStart(3, '0');
    const chapter = { id, title: piece.title, kind: classifyLabel(piece.title), words: piece.words, blocks: piece.blocks };
    chapters.push(chapter);

    if (usedTitles.has(piece.title)) {
      anomalies.push({ chapterId: id, title: piece.title, type: '标题重复', detail: `与 ${usedTitles.get(piece.title)} 重名` });
    } else {
      usedTitles.set(piece.title, id);
    }
    if (!piece.blocks.length) {
      anomalies.push({ chapterId: id, title: piece.title, type: '空篇', detail: '清洗后没有任何段落' });
    }
    if (piece.words > 0 && piece.words < TXT_ANOMALY_SHORT) {
      anomalies.push({ chapterId: id, title: piece.title, type: '短篇', detail: `${piece.words} 字` });
    }
    if (piece.words > TXT_ANOMALY_LONG) {
      anomalies.push({ chapterId: id, title: piece.title, type: '超长篇', detail: `${piece.words} 字` });
    }
    if (/[（(][^）)]{0,6}(社|报)[）)]/.test(piece.title)) {
      anomalies.push({ chapterId: id, title: piece.title, type: '可疑篇名', detail: '疑似正文中的新闻电讯小标题' });
    } else if (/……[”」』]?$/.test(piece.title)) {
      anomalies.push({ chapterId: id, title: piece.title, type: '可疑篇名', detail: '疑似正文中截断的引语' });
    } else if (/^[的了着]/.test(piece.title)) {
      anomalies.push({ chapterId: id, title: piece.title, type: '可疑篇名', detail: '疑似正文断行' });
    } else if (/[！]$/.test(piece.title) || piece.title.length >= 20) {
      anomalies.push({ chapterId: id, title: piece.title, type: '可疑篇名', detail: '疑似正文语句' });
    }
  });

  for (const a of parsed.anomalies) {
    anomalies.push({ chapterId: '-', ...a });
  }

  const wordCount = chapters.reduce((sum, c) => sum + c.words, 0);
  if (sourceCjk !== source.cjk) {
    anomalies.push({
      chapterId: '-',
      title: '(整书)',
      type: '源汉字数不符',
      detail: `实测 ${sourceCjk} / CORPUS ${source.cjk}`,
    });
  }

  return {
    book: {
      id: source.id,
      title: source.title,
      authorId: LUXUN_AUTHOR.id,
      authorName: LUXUN_AUTHOR.name,
      groupId: source.groupId,
      seriesOrder: source.seriesOrder,
      year: source.year,
      yearText: source.yearText,
      description: source.description,
      wordCount,
      chapterCount: chapters.length,
      chapters,
    },
    anomalies,
    stats: {
      sourceFile: source.file,
      sourceWords,
      sourceCjk,
      expectedCjk: source.cjk,
      expectedCount: source.count,
      corpusEntries: source.corpusEntries ?? source.count,
      outWords: wordCount,
      removed: sourceWords - wordCount,
      dropped: parsed.dropped,
    },
  };
}

function buildCatalog(books) {
  const byId = new Map(books.map((b) => [b.id, b]));
  return {
    version: 1,
    generatedAt: new Date().toISOString(),
    stats: {
      authors: AUTHORS.length,
      books: books.length,
      chapters: books.reduce((s, b) => s + b.chapterCount, 0),
      words: books.reduce((s, b) => s + b.wordCount, 0),
    },
    authors: AUTHORS.map(({ author, groups }) => ({
      ...author,
      groups: groups
        .map((g) => ({
          id: g.id,
          name: g.name,
          bookIds: g.bookIds.filter((id) => byId.has(id)),
        }))
        .filter((g) => g.bookIds.length),
      books: books
        .filter((b) => b.authorId === author.id)
        .map((b) => ({
          id: b.id,
          title: b.title,
          year: b.year,
          yearText: b.yearText,
          groupId: b.groupId,
          seriesOrder: b.seriesOrder,
          description: b.description,
          wordCount: b.wordCount,
          chapterCount: b.chapterCount,
          chapters: b.chapters.map((c) => ({
            id: c.id,
            title: c.title,
            kind: c.kind,
            words: c.words,
            path: `books/${b.id}/chapters/${c.id}.json`,
          })),
        })),
    })),
  };
}

async function writeBook(book, prevBookId, nextBookId) {
  const dir = path.join(DATA_DIR, 'books', book.id);
  await fs.mkdir(path.join(dir, 'chapters'), { recursive: true });

  for (const chapter of book.chapters) {
    const payload = {
      bookId: book.id,
      id: chapter.id,
      title: chapter.title,
      kind: chapter.kind,
      words: chapter.words,
      blocks: chapter.blocks,
    };
    await fs.writeFile(
      path.join(dir, 'chapters', `${chapter.id}.json`),
      JSON.stringify(payload),
      'utf8',
    );
  }

  const meta = {
    id: book.id,
    title: book.title,
    authorId: book.authorId,
    authorName: book.authorName,
    groupId: book.groupId,
    seriesOrder: book.seriesOrder,
    year: book.year,
    yearText: book.yearText,
    description: book.description,
    wordCount: book.wordCount,
    chapterCount: book.chapterCount,
    prevBookId: prevBookId ?? null,
    nextBookId: nextBookId ?? null,
    chapters: book.chapters.map((c) => ({
      id: c.id,
      title: c.title,
      kind: c.kind,
      words: c.words,
      path: `books/${book.id}/chapters/${c.id}.json`,
    })),
  };
  await fs.writeFile(path.join(dir, 'meta.json'), JSON.stringify(meta, null, 2), 'utf8');
}

const fmt = (n) => n.toLocaleString('zh-CN');

function buildReport(epubRows, txtRows, catalog) {
  const lines = [];
  lines.push('# 导入校对报告', '');
  lines.push(`生成时间：${catalog.generatedAt}`, '');
  lines.push('## 总览', '');
  lines.push(`- 作者：${catalog.stats.authors} 位（金庸、鲁迅）`);
  lines.push(`- 作品：${catalog.stats.books} 部`);
  lines.push(`- 章节：${catalog.stats.chapters} 章`);
  lines.push(`- 总字数（不含标点空白）：${fmt(catalog.stats.words)}`);
  lines.push('');

  lines.push('## 一、金庸 epub');
  lines.push('');
  lines.push('### 素材清单');
  lines.push('');
  lines.push('| 源文件 | 大小 | SHA1 | spine 正文条目 | 目录条目 |');
  lines.push('| --- | ---: | --- | ---: | ---: |');
  const seenSources = new Set();
  for (const r of epubRows) {
    if (seenSources.has(r.sourceFile)) continue;
    seenSources.add(r.sourceFile);
    lines.push(
      `| ${r.sourceFile} | ${(r.size / 1024 / 1024).toFixed(2)} MB | ${r.sha1.slice(0, 12)} | ${r.spineSections} | ${r.navCount} |`,
    );
  }
  lines.push('');
  lines.push('### 分书校验');
  lines.push('');
  lines.push('| 作品 | 章数 | 源字数 | 产出字数 | 已剔除重复标题 | 残差 | 差异率 | 衔接 |');
  lines.push('| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |');
  for (const r of epubRows) {
    lines.push(
      `| ${r.book.title} | ${r.book.chapterCount} | ${fmt(r.sourceWords)} | ${fmt(r.outWords)} | ${fmt(r.removedTitleWords)} | ${fmt(r.diff - r.removedTitleWords)} | ${(r.diffRate * 100).toFixed(2)}% | ${r.chain} |`,
    );
  }
  lines.push('');
  lines.push('### 章节首尾抽查');
  lines.push('');
  lines.push('| 作品 | 首章 | 章首 40 字 | 末章 | 章末 40 字 |');
  lines.push('| --- | --- | --- | --- | --- |');
  for (const r of epubRows) {
    const first = r.book.chapters[0];
    const last = r.book.chapters[r.book.chapters.length - 1];
    const head = first.blocks.map((b) => b.v).join('').slice(0, 40);
    const tail = last.blocks.map((b) => b.v).join('').slice(-40);
    lines.push(`| ${r.book.title} | ${first.title} | ${head}… | ${last.title} | …${tail} |`);
  }
  lines.push('');

  lines.push('## 二、鲁迅 txt 切分校验');
  lines.push('');
  lines.push(
    '| 作品 | 分组 | 切分篇数 | CORPUS 条目 | 篇数校验 | 源汉字 | 产出字数 | 源汉字校验 | 剔除字数 |',
  );
  lines.push('| --- | --- | ---: | ---: | :---: | ---: | ---: | :---: | ---: |');
  for (const r of txtRows) {
    const s = r.stats;
    const group = LUXUN_GROUPS.find((g) => g.id === r.book.groupId)?.name ?? '';
    const countOk = r.book.chapterCount === s.expectedCount;
    const cjkOk = s.sourceCjk === s.expectedCjk;
    lines.push(
      `| ${r.book.title} | ${group} | ${r.book.chapterCount} | ${s.corpusEntries} | ${countOk ? '✓' : '✗'} | ${fmt(s.sourceCjk)} | ${fmt(s.outWords)} | ${cjkOk ? '✓' : '✗'} | ${fmt(s.removed)} |`,
    );
  }
  const sumChapters = txtRows.reduce((n, r) => n + r.book.chapterCount, 0);
  const sumWords = txtRows.reduce((n, r) => n + r.book.wordCount, 0);
  const sumCjk = txtRows.reduce((n, r) => n + r.stats.sourceCjk, 0);
  lines.push(
    `| **合计** |  | **${sumChapters}** | ${txtRows.reduce((n, r) => n + r.stats.corpusEntries, 0)} |  | ${fmt(sumCjk)} | ${fmt(sumWords)} |  |  |`,
  );
  lines.push('');
  lines.push(
    '切分说明：篇数由 CORPUS.md 的实际篇名数约束（热风按《随感录》逐篇计为 42，CORPUS 的 23 条为连号合并条目）；源汉字数为对整份 txt 的 CJK 计数，用于核对语料是否完整。',
  );
  lines.push('');
  lines.push('### 分书篇目');
  lines.push('');
  for (const r of txtRows) {
    lines.push(`- **${r.book.title}**（${r.book.chapterCount} 篇）：${r.book.chapters.map((c) => c.title).join('、')}`);
  }
  lines.push('');
  lines.push('### 篇目首尾抽查');
  lines.push('');
  lines.push('| 作品 | 首篇 | 篇首 40 字 | 末篇 | 篇末 40 字 |');
  lines.push('| --- | --- | --- | --- | --- |');
  for (const r of txtRows) {
    const first = r.book.chapters[0];
    const last = r.book.chapters[r.book.chapters.length - 1];
    const head = first.blocks.map((b) => b.v).join('').slice(0, 40);
    const tail = last.blocks.map((b) => b.v).join('').slice(-40);
    lines.push(`| ${r.book.title} | ${first.title} | ${head}… | ${last.title} | …${tail} |`);
  }
  lines.push('');

  const allAnomalies = [
    ...epubRows.flatMap((r) => r.anomalies.map((a) => ({ book: r.book.title, ...a }))),
    ...txtRows.flatMap((r) => r.anomalies.map((a) => ({ book: r.book.title, ...a }))),
  ];
  lines.push('## 三、异常清单');
  lines.push('');
  if (!allAnomalies.length) {
    lines.push('无。', '');
  } else {
    lines.push('| 作品 | 篇/章号 | 标题 | 类型 | 说明 |');
    lines.push('| --- | --- | --- | --- | --- |');
    for (const a of allAnomalies) {
      lines.push(`| ${a.book} | ${a.chapterId} | ${a.title} | ${a.type} | ${a.detail} |`);
    }
    lines.push('');
  }

  lines.push('## 四、清洗与切分说明');
  lines.push('');
  lines.push('- 金庸：章节切分以 epub 的 NCX 目录为准，spine 顺序即阅读顺序。');
  lines.push('- 金庸：合集《雪山飞狐-鸳鸯刀-白马啸西风》按目录条目拆成 3 部独立作品；与标题重复的首段、纯分隔线、页码行、水印行已剔除。');
  lines.push('- 金庸：《鸳鸯刀》在源文件中是未分节的整篇，按单章保留并标记为“整篇单章”。');
  lines.push(
    '- 鲁迅：只读取 `raw/luxun/simplified/`，`raw/luxun/` 下的繁体原件不参与导入。按空行切段后，以“篇名独占一行、篇末带【注释】”的体例识别篇名；篇名数取 CORPUS.md 记载值作为约束，用动态规划在候选行中选出最优切分。',
  );
  lines.push(
    '- 鲁迅：剔除书名页、`署名：`/`著者：`行、花边文学篇名后的笔名行、页码行；标题尾部的注释角标（如〔１〕、①）与站点点缀（◇、※）一并清除。',
  );
  lines.push(
    '- 鲁迅：`【注释】` 区块保留在所属篇末，正文中的“一”“二”等分节序号与“第一章”类标题转为 h3 块，便于阅读器分段。',
  );
  lines.push(
    '- 鲁迅：热风按《随感录》逐篇切分，实际 42 篇；华盖集《咬文嚼字》(一、二)、花边文学《康伯度答文公直》按语料原样合并。',
  );
  lines.push(
    '- 鲁迅：《呐喊》《彷徨》的旧文本篇序被打乱，已按初版篇目重排；其余各集保持源文件篇序。',
  );
  lines.push(
    '- 鲁迅：对两处源文本缺陷做了定点修复：《而已集》补回《黄花节的杂感》，《南腔北调集》拆出与正文粘连的《祝中俄文字之交》。',
  );
  lines.push(
    '- 鲁迅：旧文本存在少量标题与正文粘连、引文小标题混入正文的情况（如《南腔北调集》部分篇目），已在异常清单中列为“可疑篇名”，建议对照博物馆篇目人工复核；《坟》源标题作《我们怎样做父亲》，通行篇名为《我们现在怎样做父亲》，此处保留原文。',
  );
  lines.push(
    '- 鲁迅：标题重复、过短/过长篇、疑似新闻电讯行或正文断行被列为“可疑篇名”，见异常清单，需人工复核。',
  );
  lines.push('');
  return lines.join('\n');
}

async function main() {
  const epubRows = [];
  const txtRows = [];
  const books = [];
  const found = new Set();

  const rootEpubs = (await fs.readdir(ROOT).catch(() => [])).filter((f) => f.toLowerCase().endsWith('.epub'));
  const rawDir = path.join(ROOT, 'raw');
  const rawEpubs = (await fs.readdir(rawDir).catch(() => [])).filter((f) => f.toLowerCase().endsWith('.epub'));

  for (const source of SOURCES) {
    const candidates = [path.join(ROOT, source.file), path.join(rawDir, source.file)];
    let filePath = null;
    for (const candidate of candidates) {
      if (await fs.stat(candidate).then((s) => s.isFile()).catch(() => false)) {
        filePath = candidate;
        break;
      }
    }
    if (!filePath) throw new Error(`缺少素材文件：${source.file}`);
    found.add(source.file);

    const buffer = await fs.readFile(filePath);
    const sha1 = crypto.createHash('sha1').update(buffer).digest('hex');
    const { meta, sections } = await loadEpub(filePath);
    const parts = splitWorks(sections, source.works);

    const built = parts.map(({ work, sections: workSections }) => buildBook(work, workSections));
    for (const b of built) {
      books.push(b.book);
      epubRows.push({
        sourceFile: source.file,
        size: buffer.length,
        sha1,
        spineSections: sections.length,
        navCount: sections.filter((s) => s.label).length,
        epubTitle: meta.title,
        sourceWords: b.stats.sourceWords,
        outWords: b.stats.outWords,
        diff: b.stats.diff,
        removedTitleWords: b.stats.removedTitleWords,
        diffRate: b.stats.diffRate,
        dropped: b.stats.dropped,
        anomalies: b.anomalies,
        book: b.book,
      });
      console.log(
        `  ${b.book.id.padEnd(12)} ${b.book.title.padEnd(8)} 章数 ${String(b.book.chapterCount).padStart(3)}  字数 ${fmt(b.book.wordCount).padStart(10)}  差异 ${(b.stats.diffRate * 100).toFixed(2)}%`,
      );
    }
  }

  const luxunDir = path.join(rawDir, 'luxun', 'simplified');
  for (const source of LUXUN_SOURCES) {
    const filePath = path.join(luxunDir, source.file);
    if (!(await fs.stat(filePath).then((s) => s.isFile()).catch(() => false))) {
      throw new Error(`缺少素材文件：raw/luxun/simplified/${source.file}`);
    }
    const buffer = await fs.readFile(filePath);
    const sha1 = crypto.createHash('sha1').update(buffer).digest('hex');
    const text = buffer.toString('utf8').replace(/^\uFEFF/, '');
    const built = buildLuxunBook(source, text);
    books.push(built.book);
    txtRows.push({
      sourceFile: `raw/luxun/simplified/${source.file}`,
      size: buffer.length,
      sha1,
      sourceWords: built.stats.sourceWords,
      outWords: built.stats.outWords,
      diff: built.stats.removed,
      diffRate: built.stats.sourceWords ? built.stats.removed / built.stats.sourceWords : 0,
      dropped: built.stats.dropped,
      stats: built.stats,
      anomalies: built.anomalies,
      book: built.book,
    });
    console.log(
      `  ${built.book.id.padEnd(22)} ${built.book.title.padEnd(8)} 篇数 ${String(built.book.chapterCount).padStart(3)}  字数 ${fmt(built.book.wordCount).padStart(10)}  剔除 ${fmt(built.stats.removed)}`,
    );
  }

  const unconfigured = [...rootEpubs, ...rawEpubs].filter((f) => !found.has(f));
  if (unconfigured.length) {
    console.warn(`\n[warn] 目录中存在未纳入配置的 epub：${unconfigured.join('、')}`);
  }

  const authorOrder = new Map(AUTHORS.map(({ author }, i) => [author.id, i]));
  books.sort(
    (a, b) => authorOrder.get(a.authorId) - authorOrder.get(b.authorId) || a.seriesOrder - b.seriesOrder,
  );

  await fs.rm(path.join(DATA_DIR, 'books'), { recursive: true, force: true });
  await fs.mkdir(path.join(DATA_DIR, 'reports'), { recursive: true });

  const chainOf = (book) => {
    const idx = books.indexOf(book);
    const prev = books[idx - 1];
    const next = books[idx + 1];
    const hasPrev = prev && prev.authorId === book.authorId;
    const hasNext = next && next.authorId === book.authorId;
    return `${hasPrev ? '← ' + prev.title : '—'} / ${hasNext ? next.title + ' →' : '—'}`;
  };

  for (let i = 0; i < books.length; i += 1) {
    const prev = books[i - 1]?.authorId === books[i].authorId ? books[i - 1].id : null;
    const next = books[i + 1]?.authorId === books[i].authorId ? books[i + 1].id : null;
    await writeBook(books[i], prev, next);
  }

  const catalog = buildCatalog(books);
  await fs.writeFile(path.join(DATA_DIR, 'catalog.json'), JSON.stringify(catalog, null, 2), 'utf8');

  epubRows.forEach((r) => {
    r.chain = chainOf(r.book);
  });
  txtRows.forEach((r) => {
    r.chain = chainOf(r.book);
  });

  const report = buildReport(epubRows, txtRows, catalog);
  await fs.writeFile(path.join(DATA_DIR, 'reports', 'import-report.md'), report, 'utf8');
  await fs.writeFile(
    path.join(DATA_DIR, 'reports', 'import-report.json'),
    JSON.stringify(
      {
        generatedAt: catalog.generatedAt,
        stats: catalog.stats,
        books: [
          ...epubRows.map((r) => ({
            id: r.book.id,
            title: r.book.title,
            authorId: r.book.authorId,
            sourceFile: r.sourceFile,
            sourceType: 'epub',
            sha1: r.sha1,
            spineSections: r.spineSections,
            chapters: r.book.chapterCount,
            sourceWords: r.sourceWords,
            outWords: r.outWords,
            diff: r.diff,
            removedTitleWords: r.removedTitleWords,
            diffRate: r.diffRate,
            dropped: r.dropped,
            anomalies: r.anomalies,
          })),
          ...txtRows.map((r) => ({
            id: r.book.id,
            title: r.book.title,
            authorId: r.book.authorId,
            sourceFile: r.sourceFile,
            sourceType: 'txt',
            sha1: r.sha1,
            chapters: r.book.chapterCount,
            expectedCount: r.stats.expectedCount,
            corpusEntries: r.stats.corpusEntries,
            sourceCjk: r.stats.sourceCjk,
            expectedCjk: r.stats.expectedCjk,
            sourceWords: r.sourceWords,
            outWords: r.outWords,
            diff: r.diff,
            diffRate: r.diffRate,
            dropped: r.dropped,
            anomalies: r.anomalies,
          })),
        ],
      },
      null,
      2,
    ),
    'utf8',
  );

  const bad = [
    ...epubRows.filter((r) => r.book.chapterCount === 0 || r.diffRate > DIFF_TOLERANCE),
    ...txtRows.filter(
      (r) => r.book.chapterCount === 0 || r.book.chapterCount !== r.stats.expectedCount || r.stats.sourceCjk !== r.stats.expectedCjk,
    ),
  ];
  console.log(
    `\n完成：${catalog.stats.books} 部 / ${catalog.stats.chapters} 章 / ${fmt(catalog.stats.words)} 字`,
  );
  console.log(`报告：data/reports/import-report.md`);
  if (bad.length) {
    console.error(`校验未通过：${bad.map((r) => r.book.title).join('、')}`);
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(`导入失败：${err.message}`);
  process.exitCode = 1;
});
