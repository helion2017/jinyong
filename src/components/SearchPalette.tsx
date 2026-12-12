import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useUiStore } from '../store/ui';
import {
  getSearchMeta,
  searchBookBody,
  type BodyHit,
  type BodySearchResult,
  type SearchMeta,
} from '../lib/search';
import { buildSegments, findMatches } from '../lib/highlight';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { useDialogFocus } from '../hooks/useDialogFocus';
import { Icon } from './Icon';
import styles from './SearchPalette.module.css';

type Mode = 'title' | 'body';

interface BodyState {
  loading: boolean;
  error: string | null;
  result: BodySearchResult | null;
}

interface PaletteItem {
  key: string;
  href: string;
}

interface BodyGroup {
  chapterId: string;
  chapterTitle: string;
  hits: BodyHit[];
  offset: number;
}

function routeBookIdOf(pathname: string): string | null {
  const read = pathname.match(/^\/read\/([^/]+)/);
  if (read) return decodeURIComponent(read[1]);
  const book = pathname.match(/^\/book\/([^/]+)/);
  if (book) return decodeURIComponent(book[1]);
  return null;
}

function Highlighted({ text, query }: { text: string; query: string }) {
  const segments = useMemo(() => buildSegments(text, findMatches(text, query)), [text, query]);
  return (
    <>
      {segments.map((segment, index) =>
        segment.hit ? (
          <mark key={index} className={styles.mark}>
            {segment.text}
          </mark>
        ) : (
          <span key={index}>{segment.text}</span>
        ),
      )}
    </>
  );
}

export function SearchPalette() {
  const open = useUiStore((state) => state.searchOpen);
  const closeSearch = useUiStore((state) => state.closeSearch);
  const location = useLocation();
  const navigate = useNavigate();
  const routeBookId = useMemo(() => routeBookIdOf(location.pathname), [location.pathname]);

  const [query, setQuery] = useState('');
  const [mode, setMode] = useState<Mode>('title');
  const [scopeId, setScopeId] = useState('');
  const [meta, setMeta] = useState<SearchMeta | null>(null);
  const [metaError, setMetaError] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const [body, setBody] = useState<BodyState>({ loading: false, error: null, result: null });

  const inputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLElement | null>(null);
  const itemRefs = useRef(new Map<string, HTMLButtonElement>());
  useDialogFocus(open, panelRef);
  useBodyScrollLock(open);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setMode('title');
    setActive(0);
    setBody({ loading: false, error: null, result: null });
    setScopeId(routeBookId ?? '');
    getSearchMeta().then(
      (value) => {
        setMeta(value);
        setMetaError(null);
      },
      (error: unknown) => setMetaError(error instanceof Error ? error.message : '搜索索引加载失败'),
    );
    const timer = window.setTimeout(() => inputRef.current?.focus(), 30);
    return () => window.clearTimeout(timer);
  }, [open, routeBookId]);

  const keyword = query.trim();

  const titleResults = useMemo(() => {
    if (!meta || !keyword) return { books: [], chapters: [] };
    const needle = keyword.toLowerCase();
    const books = meta.books
      .filter(
        (book) =>
          book.title.toLowerCase().includes(needle) || book.authorName.toLowerCase().includes(needle),
      )
      .slice(0, 8);
    const chapters: { book: SearchMeta['books'][number]; chapterId: string; title: string }[] = [];
    for (const book of meta.books) {
      for (const [chapterId, title] of book.chapters) {
        if (!title.toLowerCase().includes(needle)) continue;
        chapters.push({ book, chapterId, title });
        if (chapters.length >= 30) break;
      }
      if (chapters.length >= 30) break;
    }
    return { books, chapters };
  }, [meta, keyword]);

  useEffect(() => {
    if (!open || mode !== 'body') return;
    if (keyword.length < 2 || !scopeId) {
      setBody({ loading: false, error: null, result: null });
      return;
    }
    let alive = true;
    setBody({ loading: true, error: null, result: null });
    const timer = window.setTimeout(() => {
      searchBookBody(scopeId, keyword).then(
        (result) => {
          if (alive) setBody({ loading: false, error: null, result });
        },
        (error: unknown) => {
          if (alive) {
            setBody({
              loading: false,
              error: error instanceof Error ? error.message : '正文检索失败',
              result: null,
            });
          }
        },
      );
    }, 180);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [open, mode, keyword, scopeId]);

  const bodyGroups = useMemo(() => {
    const groups: BodyGroup[] = [];
    for (const hit of body.result?.hits ?? []) {
      const last = groups[groups.length - 1];
      if (last && last.chapterId === hit.chapterId) last.hits.push(hit);
      else groups.push({ chapterId: hit.chapterId, chapterTitle: hit.chapterTitle, hits: [hit], offset: 0 });
    }
    let offset = 0;
    for (const group of groups) {
      group.offset = offset;
      offset += group.hits.length;
    }
    return groups;
  }, [body.result]);

  const items = useMemo<PaletteItem[]>(() => {
    if (mode === 'body') {
      return (body.result?.hits ?? []).map((hit) => ({
        key: `body:${hit.chapterId}:${hit.blockIndex}`,
        href: `/read/${hit.bookId}/${hit.chapterId}?q=${encodeURIComponent(body.result?.query ?? '')}&p=${hit.blockIndex}`,
      }));
    }
    return [
      ...titleResults.books.map((book) => ({ key: `book:${book.id}`, href: `/book/${book.id}` })),
      ...titleResults.chapters.map((item) => ({
        key: `chapter:${item.book.id}:${item.chapterId}`,
        href: `/read/${item.book.id}/${item.chapterId}`,
      })),
    ];
  }, [mode, body.result, titleResults]);

  useEffect(() => {
    setActive(0);
  }, [keyword, mode, scopeId]);

  useEffect(() => {
    setActive((value) => Math.min(value, Math.max(0, items.length - 1)));
  }, [items.length]);

  useEffect(() => {
    const key = items[active]?.key;
    if (!key) return;
    itemRefs.current.get(key)?.scrollIntoView({ block: 'nearest' });
  }, [active, items]);

  if (!open) return null;

  const go = (href: string) => {
    navigate(href);
    closeSearch();
  };

  const setItemRef = (key: string) => (element: HTMLButtonElement | null) => {
    if (element) itemRefs.current.set(key, element);
    else itemRefs.current.delete(key);
  };

  const onInputKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive((value) => Math.min(items.length - 1, value + 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((value) => Math.max(0, value - 1));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const item = items[active];
      if (item) go(item.href);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      closeSearch();
    }
  };

  const scopeTitle = meta?.books.find((book) => book.id === scopeId)?.title ?? '';

  return (
    <div className={styles.root}>
      <button type="button" className={styles.backdrop} onClick={closeSearch} aria-label="关闭搜索" tabIndex={-1} />
      <section ref={panelRef} className={styles.panel} role="dialog" aria-modal="true" aria-label="站内搜索">
        <div className={styles.searchRow}>
          <Icon name="search" size={18} />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={onInputKeyDown}
            placeholder="搜索书名、篇名，或检索正文…"
            type="search"
            autoComplete="off"
            spellCheck={false}
            aria-label="搜索"
          />
          <kbd className={styles.esc}>Esc</kbd>
        </div>

        <div className={styles.scopeRow}>
          <div className={styles.modes} role="tablist" aria-label="检索范围">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'title'}
              className={`${styles.mode} ${mode === 'title' ? styles.modeActive : ''}`}
              onClick={() => setMode('title')}
            >
              书目
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'body'}
              className={`${styles.mode} ${mode === 'body' ? styles.modeActive : ''}`}
              onClick={() => setMode('body')}
            >
              正文
            </button>
          </div>
          {mode === 'body' ? (
            <label className={styles.scopePicker}>
              <span className="visually-hidden">选择检索作品</span>
              <select value={scopeId} onChange={(event) => setScopeId(event.target.value)}>
                <option value="">选择作品…</option>
                {meta?.books.map((book) => (
                  <option key={book.id} value={book.id}>
                    {book.title}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <span className={styles.scopeHint}>书名与篇名，随输随出</span>
          )}
          {mode === 'body' && (
            <span className={styles.scopeHint}>
              {scopeTitle ? `《${scopeTitle}》首次检索需下载正文索引，之后缓存在本地` : '首次检索会下载并缓存该作品正文索引'}
            </span>
          )}
        </div>

        <div className={styles.results}>
          {mode === 'title' ? (
            <>
              {metaError && <p className={styles.error}>{metaError}</p>}
              {!meta && !metaError && <p className={styles.loading}>正在加载书目索引…</p>}
              {meta && !keyword && (
                <p className={styles.tips}>
                  输入书名或篇名开始检索，例如「射雕」「孔乙己」，也可以切到正文范围检索全书原句。
                </p>
              )}
              {meta && keyword && titleResults.books.length === 0 && titleResults.chapters.length === 0 && (
                <p className={styles.empty}>没有找到匹配「{keyword}」的书名或篇名。</p>
              )}

              {titleResults.books.length > 0 && (
                <section className={styles.section}>
                  <h3 className={styles.sectionTitle}>作品 · {titleResults.books.length}</h3>
                  {titleResults.books.map((book, index) => (
                    <button
                      key={book.id}
                      ref={setItemRef(`book:${book.id}`)}
                      type="button"
                      className={`${styles.row} ${active === index ? styles.active : ''}`}
                      onMouseEnter={() => setActive(index)}
                      onClick={() => go(`/book/${book.id}`)}
                    >
                      <Icon name="book" size={16} />
                      <span className={styles.rowMain}>
                        <span className={styles.rowTitle}>
                          <Highlighted text={book.title} query={keyword} />
                        </span>
                        <span className={styles.rowMeta}>
                          {book.authorName} · {book.chapters.length} 篇
                        </span>
                      </span>
                      <Icon name="chevron-right" size={14} />
                    </button>
                  ))}
                </section>
              )}

              {titleResults.chapters.length > 0 && (
                <section className={styles.section}>
                  <h3 className={styles.sectionTitle}>篇名 · {titleResults.chapters.length}</h3>
                  {titleResults.chapters.map((item, index) => {
                    const itemIndex = titleResults.books.length + index;
                    return (
                      <button
                        key={`${item.book.id}:${item.chapterId}`}
                        ref={setItemRef(`chapter:${item.book.id}:${item.chapterId}`)}
                        type="button"
                        className={`${styles.row} ${active === itemIndex ? styles.active : ''}`}
                        onMouseEnter={() => setActive(itemIndex)}
                        onClick={() => go(`/read/${item.book.id}/${item.chapterId}`)}
                      >
                        <Icon name="list" size={16} />
                        <span className={styles.rowMain}>
                          <span className={styles.rowTitle}>
                            <Highlighted text={item.title} query={keyword} />
                          </span>
                          <span className={styles.rowMeta}>{item.book.title}</span>
                        </span>
                        <Icon name="chevron-right" size={14} />
                      </button>
                    );
                  })}
                </section>
              )}
            </>
          ) : (
            <>
              {!scopeId && <p className={styles.tips}>先选择要检索的作品，再输入至少两个字。</p>}
              {scopeId && keyword.length < 2 && <p className={styles.tips}>正文检索请输入至少两个字。</p>}
              {body.loading && <p className={styles.loading}>正在检索正文，首次可能需要下载该作品索引…</p>}
              {body.error && <p className={styles.error}>{body.error}</p>}
              {body.result && !body.loading && body.result.hitCount === 0 && (
                <p className={styles.empty}>《{body.result.bookTitle}》正文中没有找到「{body.result.query}」。</p>
              )}
              {body.result && !body.loading && body.result.hitCount > 0 && (
                <p className={styles.summary}>
                  在《{body.result.bookTitle}》中找到 {body.result.paragraphCount} 段、共 {body.result.hitCount} 处
                  {body.result.truncated ? '（结果较多，仅展示部分）' : ''}
                </p>
              )}
              {bodyGroups.map((group) => (
                <section key={group.chapterId} className={styles.section}>
                  <h3 className={styles.sectionTitle}>
                    {group.chapterTitle}
                    <span className={styles.sectionCount}>{group.hits.length} 段</span>
                  </h3>
                  {group.hits.map((hit, indexInGroup) => {
                    const itemIndex = group.offset + indexInGroup;
                    const href = `/read/${hit.bookId}/${hit.chapterId}?q=${encodeURIComponent(body.result?.query ?? '')}&p=${hit.blockIndex}`;
                    return (
                      <button
                        key={`${hit.chapterId}:${hit.blockIndex}`}
                        ref={setItemRef(items[itemIndex]?.key ?? `${hit.chapterId}:${hit.blockIndex}`)}
                        type="button"
                        className={`${styles.hit} ${active === itemIndex ? styles.active : ''}`}
                        onMouseEnter={() => setActive(itemIndex)}
                        onClick={() => go(href)}
                      >
                        <span className={styles.hitMeta}>
                          第 {hit.blockIndex + 1} 段
                          {hit.count > 1 && <span className={styles.hitCount}>命中 {hit.count} 次</span>}
                        </span>
                        <span className={styles.hitText}>
                          {hit.snippet.map((segment, index) =>
                            segment.hit ? (
                              <mark key={index} className={styles.mark}>
                                {segment.text}
                              </mark>
                            ) : (
                              <span key={index}>{segment.text}</span>
                            ),
                          )}
                        </span>
                      </button>
                    );
                  })}
                </section>
              ))}
            </>
          )}
        </div>

        <footer className={styles.footer}>
          <span className={styles.keys}>
            <kbd>↑</kbd>
            <kbd>↓</kbd> 选择
          </span>
          <span className={styles.keys}>
            <kbd>↵</kbd> 打开
          </span>
          <span className={styles.keys}>
            <kbd>Esc</kbd> 关闭
          </span>
          <span className={styles.footerCount}>
            {mode === 'title'
              ? keyword && items.length > 0
                ? `${items.length} 条`
                : ''
              : body.result
                ? `${body.result.paragraphCount} 段 / ${body.result.hitCount} 处`
                : ''}
          </span>
        </footer>
      </section>
    </div>
  );
}
