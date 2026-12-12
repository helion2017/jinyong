// 鲁迅简体 txt 语料解析。
// 体例：首行《书名》，各篇篇名独占一行，段落以空行分隔，篇末常带【注释】区块。
// 切分策略：先用宽松规则收集“像篇名”的行作候选，再用动态规划选出与 CORPUS.md 篇数一致的
// 最优序列：篇名本身要像标题，篇名之间的区段要有成段正文、且（有注释的书）应包含【注释】。

const CJK_RE = /[\u3400-\u4dbf\u4e00-\u9fff]/;
const WORD_RE = /[\p{L}\p{N}]/gu;

export const countWords = (s) => (s.match(WORD_RE) ?? []).length;

const CN_NUM = '〇零一二三四五六七八九十百千两';
const NUMERAL_RE = /^[一二三四五六七八九十百千〇零0-9]+$/;
const CHAPTER_RE = new RegExp(`^第[${CN_NUM}0-9]+[章节回部篇]`);
const SUBHEAD_RE = new RegExp(`^[${CN_NUM}]{1,3}\\s+\\S`); // “一 读经与读史”式的内部分节
const DATE_RE = new RegExp(`^[${CN_NUM}0-9]{2,4}年[^，。：；]{0,12}[月日]`);
const MONTH_DAY_RE = new RegExp(`^[${CN_NUM}]{1,3}月[${CN_NUM}]{1,3}[日号]`);
const DATE_SIGN_RE = new RegExp(
  `^[${CN_NUM}0-9]{2,4}年[^，。：；]{0,20}[作记写校]$|^[${CN_NUM}]{1,4}[，,、][${CN_NUM}0-9]{1,3}([，,、][${CN_NUM}0-9]{1,3})*$`,
);
const META_RE = /^(著者|作者|署名|译者|编者|校者|选自|原载|本篇最初)[：:︰]?/;
const NOTES_RE = /^(【注释】|〔注释〕|注释[︰：:]?|注\s*释)$/;
const BYLINE_RE = /记于|作于|写于/;
const SEPARATOR_RE = /^[\s\-—–_=*·~．.。…※§#◇◆]{3,}$/;
const PAGE_NUMBER_RE = /^\d{1,4}$/;
const SITE_MARK_RE = /^[◇◆▲△○●※]+\s*/;
const NOTE_REF_RE = /[〔【][0-9０-９一二三四五六七八九十]{1,3}[〕】]|<\d+>/g;
const CIRC_NOTE_TAIL_RE = /[\s①-⑳⑴-⒇]*$/;
const CORRESPONDENT_RE = new RegExp(`^[${CN_NUM}\u4e00-\u9fff]{2,4}[\\s　]+[${CN_NUM}0-9]{1,4}[月，,]`);
const LETTER_CLOSE_RE = /专此|即祝|敬祝|此致|并请|并问|布达|布复|顺颂/;
const PINYIN_RE = /^[^\x00-\x7F]{1,4}\s+[a-zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜü][a-zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜü·]*$/i;
const DATE_RANGE_RE = new RegExp(`^[${CN_NUM}0-9]{1,4}月[^，。]{0,12}[日夜号]$`);
const GROUP_HEAD_RE = /^随感录[0-9]+[～~][0-9]+$/;
const SUBITEM_RE = /^(其[一二三四五六七八九十]|[上中下]篇|备考|附录)$/;
const STRUCT_TITLE_RE = /^(题辞|题记|小引|序言|序|前记|后记|附记|补记|目次|译著书目)$/;
// “来 信”“调 和”式的文内小标题
const SPACED_HEAD_RE = /^[\u4e00-\u9fff]{1,3}\s[\u4e00-\u9fff]{1,6}$/;

const isLatinOnly = (t) => /^[A-Za-z][A-Za-z0-9\s．.,'’\-－]*$/.test(t);
const isNameLike = (t) => /^[\u4e00-\u9fff]{2,4}$/.test(t);
const hasTerminal = (t) => /[。！？…‥…”」』）:：；)\]]$/.test(t);
const balanced = (t, open, close) => {
  let depth = 0;
  for (const ch of t) {
    if (open.includes(ch)) depth += 1;
    else if (close.includes(ch)) depth -= 1;
    if (depth < 0) return false;
  }
  return depth === 0;
};

const isBalanced = (t) =>
  balanced(t, '（(', '）)') &&
  balanced(t, '《', '》') &&
  balanced(t, '【', '】') &&
  balanced(t, '〔', '〕') &&
  balanced(t, '“', '”"');

/** 清理标题行：去站点点缀、去注释角标，保留副题 */
export function cleanTitle(raw) {
  return raw
    .replace(/\s+/g, ' ')
    .trim()
    .replace(SITE_MARK_RE, '')
    .replace(NOTE_REF_RE, '')
    .replace(CIRC_NOTE_TAIL_RE, '')
    .trim();
}

/** 标题之后、正文之前常见的非正文行：副题、篇目角标、署名、信函抬头等 */
function isLeadIn(t, next) {
  if (!t) return true;
  if (NUMERAL_RE.test(t) || CHAPTER_RE.test(t) || SUBHEAD_RE.test(t)) return true;
  if (META_RE.test(t)) return true;
  if (/^[─—–－]/.test(t)) return true;
  if (/^[〔【（(].*[〕】）)]\s*[①-⑳]?$/.test(t)) return true;
  if (/^[◇◆▲△○●※]/.test(t)) return true;
  if (/^[①-⑳⑴-⒇]/.test(t)) return true;
  if (isLatinOnly(t)) return true;
  if (CORRESPONDENT_RE.test(t)) return true;
  if (t === '完') return true;
  // 花边文学于篇名后单列笔名
  if (isNameLike(t) && next && next.length >= 25) return true;
  return false;
}

const bodyish = (t) => Boolean(t) && (t.length >= 25 || hasTerminal(t) || /[”」』]$/.test(t));

function prevLooksLikePieceEnd(prev) {
  if (NOTES_RE.test(prev)) return true;
  const p = cleanTitle(prev);
  if (!p) return true;
  if (hasTerminal(p)) return true;
  if (/[日夜记写上楼下﹞】〕]$/.test(p)) return true;
  if (DATE_RE.test(p) || MONTH_DAY_RE.test(p)) return true;
  if (/^[①-⑳⑴-⒇]/.test(p)) return true;
  if (isLatinOnly(p)) return true;
  return false;
}

/** 宽松候选：只排除显然不是篇名的行 */
function isCandidate(t) {
  if (!t || t.length > 30) return false;
  if (!CJK_RE.test(t)) return false;
  if (!/^[《“「\u4e00-\u9fff]/.test(t)) return false;
  if (GROUP_HEAD_RE.test(t) || SUBITEM_RE.test(t) || SPACED_HEAD_RE.test(t)) return false;
  if (/[。；：︰﹕]/.test(t)) return false;
  if (/[，、]$/.test(t)) return false;
  if (/[…—－─~～]$/.test(t)) return false;
  if (/[（(﹙][^）)﹚]{0,8}文\s*\//.test(t)) return false;
  if (NUMERAL_RE.test(t) || CHAPTER_RE.test(t) || SUBHEAD_RE.test(t)) return false;
  if (DATE_RE.test(t) || MONTH_DAY_RE.test(t)) return false;
  if (META_RE.test(t)) return false;
  if (/^[（(〔【\[0-9０-９A-Za-z]/.test(t)) return false;
  if (SEPARATOR_RE.test(t) || PAGE_NUMBER_RE.test(t)) return false;
  return true;
}

function titleScore(blocks, i) {
  const t = cleanTitle(blocks[i]);
  let s = 0;
  if (t.length <= 12) s += 6;
  else if (t.length <= 20) s += 3;
  else if (t.length <= 24) s -= 8;
  else s -= 20;
  s += isBalanced(t) ? 2 : -25;
  if (/[！？]/.test(t)) s -= /[”」』][！？]$/.test(t) && t.length <= 12 ? 4 : 25;
  if (/[？]/.test(t) && !/[！]/.test(t)) s += 17; // 问句篇名在鲁迅集中很常见，抵消上面的扣分
  if ((t.match(/\s/g) ?? []).length >= 2) s -= 15;
  if (/[日的祝请问达复逗]$/.test(t)) s -= 15;
  if (LETTER_CLOSE_RE.test(t)) s -= 25;
  if (DATE_SIGN_RE.test(t) || DATE_RANGE_RE.test(t)) s -= 30;
  if (PINYIN_RE.test(t) || /[A-Za-z]$/.test(t) || t.includes('|')) s -= 25;
  if (BYLINE_RE.test(t) || CORRESPONDENT_RE.test(t)) s -= 25;
  if (t === '完') s -= 40;
  if (t === '鲁迅' || t === '钞件') s -= 30;
  const parenName = t.match(/^\S+\s[（(]([^）)]{1,6})[）)]$/);
  if (parenName && /^[\u4e00-\u9fff]{2,3}$/.test(parenName[1]) && !/^其/.test(parenName[1])) s -= 25;
  if (STRUCT_TITLE_RE.test(t)) s += 12;
  if (/[论记谈说序集评答寄致题编跋]/.test(t)) s += 4;
  if (/[＋＝]/.test(t)) s -= 25;
  // 剧本对白、诗行：单字角色名 + 破折号
  if (/^.{1,2}[—─－]{1,2}/.test(t)) s -= 30;
  if (/^“.+[！？]”$/.test(t)) s -= 30;
  // 句末被截断的引语，如“劈柴，……”
  if (/……[”」』]?$/.test(t)) s -= 25;
  // 新闻电讯小标题，如“吴敬恒讲纪念意义（中央社）”
  if (/[（(][^）)]{0,6}(社|报)[）)]/.test(t)) s -= 30;
  if (/^[的了着]|的音译/.test(t)) s -= 20;
  if (i + 1 < blocks.length && /^[①-⑳⑴-⒇]/.test(blocks[i + 1])) s -= 30;

  let j = i + 1;
  while (j < blocks.length && isLeadIn(cleanTitle(blocks[j]), blocks[j + 1])) j += 1;
  let followedByBody = false;
  for (let d = 0; d < 4 && j + d < blocks.length; d += 1) {
    if (bodyish(blocks[j + d])) {
      followedByBody = true;
      break;
    }
  }
  if (followedByBody) s += 8;
  if (i > 0 && prevLooksLikePieceEnd(blocks[i - 1])) s += 8;
  // 篇名通常紧接上一篇的注释或日期
  const prevRaw = i > 0 ? blocks[i - 1] : '';
  if (NOTES_RE.test(prevRaw)) s += 6;
  else if (i > 0 && (/^[①-⑳⑴-⒇〔(（]/.test(prevRaw) || /本篇最初|参看/.test(prevRaw))) s += 12;
  return s;
}

/** 首行书名页 / “野草/鲁迅”式抬头 */
function isBookHeader(t, index) {
  if (index !== 0) return false;
  return /^《[^》]+》$/.test(t) || /^[\u4e00-\u9fff·]+[\/／][\u4e00-\u9fff·]+$/.test(t);
}

/** 动态规划：从候选中选出 count 个篇名，使篇名得分与区段得分之和最大 */
function selectTitles(blocks, count, mustInclude = []) {
  // 篇名后紧跟 2-3 字笔名、再往下是大段正文：该笔名行是发表签名，不作篇名候选
  const bylines = new Set();
  for (let i = 1; i + 1 < blocks.length; i += 1) {
    const t = cleanTitle(blocks[i]);
    if (!/^[\u4e00-\u9fff]{2,3}$/.test(t)) continue;
    const prev = cleanTitle(blocks[i - 1]);
    if (!isCandidate(prev)) continue;
    if (BYLINE_RE.test(prev) || DATE_SIGN_RE.test(prev) || /[。，；：]$/.test(prev)) continue;
    if (blocks[i + 1].length >= 10) bylines.add(i);
  }

  const must = new Set(mustInclude.map((t) => cleanTitle(t)));
  const cand = [];
  for (let i = 0; i < blocks.length; i += 1) {
    if (bylines.has(i)) continue;
    const t = cleanTitle(blocks[i]);
    if (isCandidate(t)) cand.push({ i, score: titleScore(blocks, i) + (must.has(t) ? 1000 : 0) });
  }
  if (cand.length < count) return null;

  // 前缀和：注释标记数、长段数
  const n = blocks.length;
  const noteLike = (t) =>
    NOTES_RE.test(t) ||
    (/^[①-⑳⑴-⒇]\s*\S/.test(t) && t.length >= 30) ||
    t.includes('本篇最初发表于') ||
    t.includes('本篇最初刊于');
  const notePrefix = new Array(n + 1).fill(0);
  const longPrefix = new Array(n + 1).fill(0);
  for (let i = 0; i < n; i += 1) {
    notePrefix[i + 1] = notePrefix[i] + (noteLike(blocks[i].trim()) ? 1 : 0);
    longPrefix[i + 1] = longPrefix[i] + (blocks[i].length >= 80 ? 1 : 0);
  }
  const notesAt = [];
  for (let i = 0; i < n; i += 1) if (noteLike(blocks[i].trim())) notesAt.push(i);
  const noteRatio = notesAt.length / count;

  const segScore = (a, b) => {
    const body = b - a - 1;
    if (body < 1) return -1000;
    let s = 0;
    const notes = notePrefix[b] - notePrefix[a + 1];
    const hasLong = longPrefix[b] - longPrefix[a + 1] > 0;
    if (notes > 0) {
      s += 12;
      let last = -1;
      for (let k = notesAt.length - 1; k >= 0; k -= 1) {
        if (notesAt[k] >= a + 1 && notesAt[k] < b) {
          last = notesAt[k];
          break;
        }
      }
      if (last > a + (b - a) * 0.55) s += 8;
    } else if (noteRatio > 0.5) {
      s -= 6;
    }
    if (hasLong) s += 6;
    else s -= 10;
    if (body >= 3) s += 2;
    return s;
  };

  const K = count;
  const C = cand.length;
  const NEG = -1e9;
  const dp = Array.from({ length: K }, () => new Array(C).fill(NEG));
  const back = Array.from({ length: K }, () => new Array(C).fill(-1));

  // 首篇之前只应有书名页等零碎行
  const headScore = (c) => {
    let s = cand[c].score;
    const before = cand[c].i;
    if (before > 2) s -= 15;
    if (longPrefix[cand[c].i] > 0) s -= 30;
    return s;
  };

  for (let c = 0; c < C; c += 1) dp[0][c] = headScore(c);

  for (let k = 1; k < K; k += 1) {
    for (let c = k; c < C; c += 1) {
      for (let p = k - 1; p < c; p += 1) {
        if (dp[k - 1][p] === NEG) continue;
        const v = dp[k - 1][p] + cand[c].score + segScore(cand[p].i, cand[c].i);
        if (v > dp[k][c]) {
          dp[k][c] = v;
          back[k][c] = p;
        }
      }
    }
  }

  let best = NEG;
  let bestC = -1;
  for (let c = K - 1; c < C; c += 1) {
    if (dp[K - 1][c] === NEG) continue;
    const v = dp[K - 1][c] + segScore(cand[c].i, n);
    if (v > best) {
      best = v;
      bestC = c;
    }
  }
  if (bestC === -1) return null;

  const picked = [];
  let c = bestC;
  for (let k = K - 1; k >= 0; k -= 1) {
    picked.push(cand[c]);
    c = back[k][c];
  }
  picked.reverse();
  return picked;
}

/**
 * 解析一部书的 txt。
 * @param {string} text
 * @param {{ count?: number, mustInclude?: string[] }} options count 为 CORPUS.md 记载的篇数，用于约束切分
 */
export function parseTxt(text, { count, mustInclude = [] } = {}) {
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  const blocks = lines.filter((l) => l !== '');
  const dropped = { header: 0, meta: 0, byline: 0, pageNumber: 0, separator: 0, empty: 0 };
  dropped.empty = lines.filter((l) => l === '').length;

  let bookTitle = null;
  if (blocks.length && isBookHeader(blocks[0], 0)) {
    bookTitle = blocks[0];
    blocks.shift();
    dropped.header += 1;
  }

  const autoMust = [];
  if (blocks.length) {
    const first = cleanTitle(blocks[0]);
    if (isCandidate(first) && STRUCT_TITLE_RE.test(first)) autoMust.push(first);
  }

  // 少数旧文本把篇名和首段粘在同一行：按配置的篇名把该行拆开
  const mustSet = new Set([...mustInclude, ...autoMust].map((t) => cleanTitle(t)));
  const expanded = [];
  for (const block of blocks) {
    let matched = null;
    for (const title of mustSet) {
      if (block !== title && block.startsWith(title)) {
        const rest = block.slice(title.length);
        if (rest.length >= 30 && /^[〔【（(]/.test(rest)) {
          matched = { title, rest: rest.replace(/^[〔【（(][^〕】）)]*[〕】）)]\s*/, '') };
          break;
        }
      }
    }
    if (matched) {
      expanded.push(matched.title, matched.rest);
    } else {
      expanded.push(block);
    }
  }

  const picked = count ? selectTitles(expanded, count, [...mustInclude, ...autoMust]) : null;
  const titleIndex = new Set(picked ? picked.map((p) => p.i) : []);

  const pieces = [];
  const anomalies = [];
  const preamble = [];
  let current = null;

  const pushBlock = (block) => {
    if (!current) {
      preamble.push(block);
      anomalies.push({ title: '(篇前)', type: '篇前散段', detail: block.v.slice(0, 40) });
      return;
    }
    current.blocks.push(block);
  };

  for (let i = 0; i < expanded.length; i += 1) {
    const raw = expanded[i];
    const clean = cleanTitle(raw);

    if (titleIndex.has(i)) {
      current = { title: clean, blocks: [], index: i };
      pieces.push(current);
      continue;
    }

    if (META_RE.test(clean)) {
      dropped.meta += 1;
      continue;
    }
    if (SEPARATOR_RE.test(raw)) {
      dropped.separator += 1;
      continue;
    }
    if (PAGE_NUMBER_RE.test(raw)) {
      dropped.pageNumber += 1;
      continue;
    }
    if (!current && !clean) continue;
    if (NOTES_RE.test(raw)) {
      pushBlock({ t: 'h3', v: clean || raw });
      continue;
    }
    if (GROUP_HEAD_RE.test(clean)) {
      pushBlock({ t: 'h3', v: clean });
      continue;
    }
    if (SUBITEM_RE.test(clean)) {
      pushBlock({ t: 'h3', v: clean });
      continue;
    }
    if (SPACED_HEAD_RE.test(clean)) {
      pushBlock({ t: 'h3', v: clean });
      continue;
    }
    if (NUMERAL_RE.test(clean) || CHAPTER_RE.test(clean) || SUBHEAD_RE.test(clean) || /[＋＝]/.test(clean)) {
      pushBlock({ t: 'h3', v: clean });
      continue;
    }
    if (!clean) continue;
    pushBlock({ t: 'p', v: clean });
  }

  // 篇名后紧跟的笔名行（花边文学）属于发表信息，不入正文
  for (const piece of pieces) {
    const first = piece.blocks[0];
    const second = piece.blocks[1];
    if (first && first.t === 'p' && isNameLike(first.v) && second && second.v.length >= 25) {
      piece.blocks.shift();
      dropped.byline += 1;
    }
  }

  // 篇名之前的零星内容（如《而已集》题辞）并入首篇，避免丢字
  if (preamble.length && pieces.length) {
    pieces[0].blocks.unshift(...preamble);
  }

  for (const piece of pieces) {
    delete piece.index;
    piece.words = piece.blocks.reduce((sum, b) => sum + countWords(b.v), 0);
    if (!piece.blocks.length) {
      anomalies.push({ title: piece.title, type: '空篇', detail: '清洗后没有任何段落' });
    }
  }

  if (count && pieces.length !== count) {
    anomalies.push({
      title: '(整书)',
      type: '篇数不符',
      detail: `期望 ${count} 篇，实际 ${pieces.length} 篇`,
    });
  }

  return { bookTitle, pieces, dropped, anomalies };
}
