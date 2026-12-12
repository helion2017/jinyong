import fs from 'node:fs/promises';
import path from 'node:path';
import JSZip from 'jszip';

const attr = (tag, name) => {
  const m = new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`, 'i').exec(tag);
  return m ? m[1] : '';
};

const decodeXml = (s) =>
  s
    .replace(/&#x([0-9a-f]+);/gi, (m, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (m, d) => String.fromCodePoint(Number(d)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');

/** 解析 NCX 的顶层 navPoint（忽略嵌套子项），返回 [{label, src}] */
function parseNcx(xml) {
  const out = [];
  const re = /<navPoint\b[^>]*>|<\/navPoint>|<navLabel>\s*<text>([\s\S]*?)<\/text>|<content\b[^>]*>/gi;
  let depth = 0;
  let current = null;
  let m;
  while ((m = re.exec(xml))) {
    const token = m[0];
    if (/^<navPoint/i.test(token)) {
      depth += 1;
      if (depth === 1) current = { label: '', src: '' };
    } else if (/^<\/navPoint/i.test(token)) {
      if (depth === 1 && current && current.label) out.push(current);
      depth = Math.max(0, depth - 1);
    } else if (depth === 1 && m[1] !== undefined) {
      current.label = decodeXml(m[1]).replace(/\s+/g, ' ').trim();
    } else if (depth === 1 && /^<content/i.test(token)) {
      current.src = attr(token, 'src');
    }
  }
  return out;
}

/** 解析 EPUB3 nav.xhtml 的目录链接 */
function parseNavDoc(html) {
  return [...html.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)].map((m) => ({
    src: m[1],
    label: decodeXml(m[2].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim(),
  }));
}

/** 从正文里兜底提取章节标题：优先 h1–h3，其次 <title> */
function extractTitle(html) {
  const h = /<h([1-3])\b[^>]*>([\s\S]*?)<\/h\1>/i.exec(html);
  if (h) {
    const text = decodeXml(h[2].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
    if (text) return text;
  }
  const t = /<title>([\s\S]*?)<\/title>/i.exec(html);
  return t ? decodeXml(t[1]).replace(/\s+/g, ' ').trim() : '';
}

/**
 * 读取 epub，按 spine 顺序返回正文条目。
 * @returns {{ meta: {title:string, creator:string, date:string}, sections: Array<{href:string,label:string,html:string}> }}
 */
export async function loadEpub(filePath) {
  const zip = await JSZip.loadAsync(await fs.readFile(filePath));
  const names = Object.keys(zip.files);

  const readText = async (name) => {
    const entry = zip.file(name);
    if (!entry) throw new Error(`epub 内缺少文件：${name}`);
    return entry.async('string');
  };

  const containerPath = names.find((n) => /META-INF\/container\.xml$/i.test(n));
  if (!containerPath) throw new Error('不是有效的 epub：缺少 META-INF/container.xml');
  const containerXml = await readText(containerPath);
  const opfRel = attr(/<rootfile\b[^>]*>/.exec(containerXml)?.[0] ?? '', 'full-path');
  if (!opfRel) throw new Error('container.xml 中没有 rootfile');
  const opfPath = opfRel.replace(/^\.?\//, '');
  const opfDir = path.posix.dirname(opfPath);
  const opf = await readText(opfPath);

  const resolve = (href) => {
    const clean = decodeURIComponent(href.split('#')[0]);
    return path.posix.normalize(path.posix.join(opfDir === '.' ? '' : opfDir, clean)).replace(/^\.\//, '');
  };

  const manifest = new Map();
  for (const m of opf.matchAll(/<item\b[^>]*>/gi)) {
    const tag = m[0];
    const id = attr(tag, 'id');
    const href = attr(tag, 'href');
    if (id && href) {
      manifest.set(id, {
        id,
        href,
        path: resolve(href),
        mediaType: attr(tag, 'media-type').toLowerCase(),
        properties: attr(tag, 'properties').toLowerCase(),
      });
    }
  }

  const spine = [...opf.matchAll(/<itemref\b[^>]*>/gi)]
    .map((m) => attr(m[0], 'idref'))
    .filter(Boolean)
    .map((id) => manifest.get(id))
    .filter(Boolean);

  // 目录：优先 NCX，其次 EPUB3 nav
  const tocItem =
    [...manifest.values()].find((i) => i.mediaType.includes('dtbncx')) ??
    [...manifest.values()].find((i) => i.properties.split(/\s+/).includes('nav'));
  let navEntries = [];
  if (tocItem) {
    const raw = await readText(tocItem.path);
    navEntries = tocItem.mediaType.includes('dtbncx') ? parseNcx(raw) : parseNavDoc(raw);
  }
  const labelByHref = new Map();
  for (const e of navEntries) {
    if (!e.src) continue;
    const key = resolve(e.src);
    if (!labelByHref.has(key)) labelByHref.set(key, e.label);
  }

  const sections = [];
  for (const item of spine) {
    if (!item.mediaType.match(/xhtml|html/)) continue;
    const html = await readText(item.path);
    sections.push({
      href: item.path,
      label: labelByHref.get(item.path) || extractTitle(html),
      html,
    });
  }

  const meta = {
    title: decodeXml(/<dc:title>([\s\S]*?)<\/dc:title>/i.exec(opf)?.[1] ?? '').trim(),
    creator: decodeXml(/<dc:creator>([\s\S]*?)<\/dc:creator>/i.exec(opf)?.[1] ?? '').trim(),
    date: decodeXml(/<dc:date>([\s\S]*?)<\/dc:date>/i.exec(opf)?.[1] ?? '').trim(),
  };

  return { meta, sections };
}
