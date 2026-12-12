import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { getBookMeta, getChapter, prefetchChapter } from '../api/data';
import type { TextBlock } from '../types';
import { useAsync } from '../hooks/useAsync';
import { useChunkedBlocks } from '../hooks/useChunkedBlocks';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { useProgressStore } from '../store/progress';
import { useSettingsStore } from '../store/settings';
import { useMarksStore } from '../store/bookmarks';
import { useUiStore } from '../store/ui';
import { clamp01, findChapterIndex, totalWords, wordsBefore } from '../lib/progress';
import { scheduleIdle } from '../lib/idle';
import { formatPercent, formatWords, kindLabel } from '../lib/format';
import { buildSegments, countMatches, findMatches, type MarkRange } from '../lib/highlight';
import { TocDrawer } from '../components/TocDrawer';
import { SettingsSheet } from '../components/SettingsSheet';
import { MarkComposer, SelectionToolbar } from '../components/ReaderMarks';
import { ErrorView } from '../components/StatusView';
import { Icon } from '../components/Icon';
import styles from './ReaderPage.module.css';

const SKELETON_WIDTHS = [96, 100, 92, 98, 88, 100, 94, 90, 97, 85, 99, 93];

interface ChapterBodyProps {
  blocks: TextBlock[];
  visible: number;
  query: string;
  highlights: Map<number, MarkRange[]>;
  bookmarks: Set<number>;
  onBookmark: (blockIndex: number, rect: DOMRect) => void;
}

// 滚动时只更新顶部进度，正文段落通过 memo 避免逐帧参与协调
const ChapterBody = memo(function ChapterBody({
  blocks,
  visible,
  query,
  highlights,
  bookmarks,
  onBookmark,
}: ChapterBodyProps) {
  if (blocks.length === 0) {
    return (
      <div className={styles.content}>
        <p className={styles.empty}>本章暂无正文。</p>
      </div>
    );
  }
  return (
    <div className={styles.content}>
      {blocks.slice(0, visible).map((block, index) => {
        const segments = buildSegments(
          block.v,
          query ? findMatches(block.v, query) : [],
          highlights.get(index),
        );
        const marked = bookmarks.has(index);
        return (
          <div key={index} className={styles.paraWrap} data-block={index}>
            <button
              type="button"
              className={styles.markBtn}
              data-on={marked ? 'true' : undefined}
              onClick={(event) => onBookmark(index, event.currentTarget.getBoundingClientRect())}
              aria-label={`${marked ? '移除' : '添加'}第 ${index + 1} 段书签`}
              title={marked ? '移除本段书签' : '添加书签'}
            >
              <Icon name="bookmark" size={15} />
            </button>
            <p className={styles.paragraph}>
              {segments.map((segment, segmentIndex) => {
                if (segment.hit && segment.mark) {
                  return (
                    <mark key={segmentIndex} className={styles.hitMark}>
                      {segment.text}
                    </mark>
                  );
                }
                if (segment.hit) {
                  return (
                    <mark key={segmentIndex} className={styles.hit}>
                      {segment.text}
                    </mark>
                  );
                }
                if (segment.mark) {
                  return (
                    <mark key={segmentIndex} className={styles.savedMark}>
                      {segment.text}
                    </mark>
                  );
                }
                return segment.text;
              })}
            </p>
          </div>
        );
      })}
    </div>
  );
});

function ReaderSkeleton() {
  return (
    <div className={styles.skeleton} aria-hidden="true">
      <span className={styles.skelKicker} />
      <span className={styles.skelTitle} />
      <span className={styles.skelMeta} />
      <div className={styles.skelLines}>
        {SKELETON_WIDTHS.map((width, index) => (
          <span key={index} className={styles.skelLine} style={{ width: `${width}%` }} />
        ))}
      </div>
    </div>
  );
}

interface SelectionState {
  blockIndex: number;
  start: number;
  end: number;
  text: string;
  x: number;
  y: number;
}

interface ComposerState {
  blockIndex: number;
  text: string;
  x: number;
  y: number;
}

function blockElementOf(node: Node | null): HTMLElement | null {
  let current: Node | null = node;
  while (current && current.nodeType !== Node.ELEMENT_NODE) current = current.parentNode;
  return current ? (current as HTMLElement).closest('[data-block]') : null;
}

export default function ReaderPage() {
  const { bookId = '', chapterId = '' } = useParams();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const bookState = useAsync(() => getBookMeta(bookId), [bookId]);
  const chapterState = useAsync(() => getChapter(bookId, chapterId), [bookId, chapterId]);
  const book = bookState.data;
  // useAsync 的清理在 effect 中生效，这里按 id 对齐，避免切换章节时短暂渲染上一章
  const chapter = chapterState.data && chapterState.data.id === chapterId ? chapterState.data : null;

  const query = (searchParams.get('q') ?? '').trim();
  const targetBlock = useMemo(() => {
    const raw = searchParams.get('p');
    if (raw === null) return null;
    const value = Number(raw);
    return Number.isInteger(value) && value >= 0 ? value : null;
  }, [searchParams]);

  const { visible, done } = useChunkedBlocks(
    `${bookId}/${chapterId}`,
    chapter?.blocks.length ?? 0,
    48,
    120,
    targetBlock === null ? 0 : targetBlock + 6,
  );

  const [tocOpen, setTocOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [ratio, setRatio] = useState(0);
  const [selection, setSelection] = useState<SelectionState | null>(null);
  const [composer, setComposer] = useState<ComposerState | null>(null);
  const [announcement, setAnnouncement] = useState('');

  const articleRef = useRef<HTMLElement | null>(null);
  const chapterTitleRef = useRef<HTMLHeadingElement | null>(null);
  const announcedRef = useRef('');
  const enteredRef = useRef(false);
  const readyRef = useRef(false);
  const restoreRef = useRef<number | null>(null);
  const ratioRef = useRef(0);
  const saveTimerRef = useRef<number | null>(null);
  const targetScrolledRef = useRef<string | null>(null);
  const searchTargetRef = useRef<number | null>(targetBlock);
  searchTargetRef.current = targetBlock;
  const fontSize = useSettingsStore((state) => state.fontSize);
  const prevFontRef = useRef(fontSize);

  const marks = useMarksStore((state) => state.marks);
  const addMark = useMarksStore((state) => state.addMark);
  const removeMark = useMarksStore((state) => state.removeMark);
  const openSearch = useUiStore((state) => state.openSearch);
  const toggleMarks = useUiStore((state) => state.toggleMarks);

  const chapterIndex = book ? findChapterIndex(book, chapterId) : -1;
  const prevChapter = book && chapterIndex > 0 ? book.chapters[chapterIndex - 1] : undefined;
  const nextChapter =
    book && chapterIndex >= 0 && chapterIndex < book.chapters.length - 1
      ? book.chapters[chapterIndex + 1]
      : undefined;

  useDocumentTitle(chapter ? `${book?.title ?? ''} ${chapter.title}`.trim() : book?.title);

  // 翻章时播报章节信息，并把焦点交给章节标题，键盘与读屏用户都能从新章节开头继续。
  // 首次进入不抢焦点，保留「skip link → 页眉 → 正文」的自然 Tab 顺序。
  useEffect(() => {
    if (!book || !chapter) return;
    const key = `${bookId}/${chapter.id}`;
    if (announcedRef.current === key) return;
    announcedRef.current = key;
    if (!enteredRef.current) {
      enteredRef.current = true;
      return;
    }
    setAnnouncement(`已进入《${book.title}》第 ${chapterIndex + 1} 章：${chapter.title}`);
    chapterTitleRef.current?.focus({ preventScroll: true });
  }, [book, chapter, bookId, chapterIndex]);

  const chapterMarks = useMemo(
    () => (chapter ? marks.filter((mark) => mark.bookId === bookId && mark.chapterId === chapter.id) : []),
    [marks, bookId, chapter],
  );

  const highlights = useMemo(() => {
    const map = new Map<number, MarkRange[]>();
    for (const mark of chapterMarks) {
      if (mark.kind !== 'highlight') continue;
      const list = map.get(mark.blockIndex);
      if (list) list.push({ start: mark.start, end: mark.end });
      else map.set(mark.blockIndex, [{ start: mark.start, end: mark.end }]);
    }
    return map;
  }, [chapterMarks]);

  const bookmarkedBlocks = useMemo(
    () =>
      new Set(
        chapterMarks.filter((mark) => mark.kind === 'bookmark').map((mark) => mark.blockIndex),
      ),
    [chapterMarks],
  );

  const searchHitCount = useMemo(() => {
    if (!chapter || !query) return 0;
    return chapter.blocks.reduce((sum, block) => sum + countMatches(block.v, query), 0);
  }, [chapter, query]);

  const updateRatio = useCallback(() => {
    const article = articleRef.current;
    if (!article) return;
    const top = article.getBoundingClientRect().top + window.scrollY;
    const max = Math.max(1, article.offsetHeight - window.innerHeight);
    const next = clamp01((window.scrollY - top) / max);
    ratioRef.current = next;
    setRatio(next);
  }, []);

  const saveNow = useCallback(() => {
    if (!readyRef.current) return;
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    useProgressStore.getState().savePosition(bookId, chapterId, ratioRef.current);
  }, [bookId, chapterId]);

  // 章节切换：决定是否恢复上次位置，并回到页首
  useEffect(() => {
    const saved = useProgressStore.getState().positions[bookId];
    restoreRef.current =
      searchTargetRef.current === null && saved && saved.chapterId === chapterId ? saved.ratio : null;
    readyRef.current = false;
    ratioRef.current = 0;
    setRatio(0);
    setSelection(null);
    setComposer(null);
    window.scrollTo(0, 0);
  }, [bookId, chapterId]);

  // 正文分块全部就位后再恢复位置，保证滚动高度准确
  useEffect(() => {
    if (!done || !chapter) return;
    const article = articleRef.current;
    if (!article) return;
    if (restoreRef.current !== null) {
      const target = restoreRef.current;
      restoreRef.current = null;
      const top = article.getBoundingClientRect().top + window.scrollY;
      const max = Math.max(1, article.offsetHeight - window.innerHeight);
      window.scrollTo(0, Math.max(0, top + target * max));
    }
    readyRef.current = true;
    updateRatio();
  }, [done, chapter, updateRatio]);

  // 从搜索结果 / 书签跳转过来时，定位到目标段落并短暂闪烁提示
  useEffect(() => {
    if (targetBlock === null || !chapter) return;
    const key = `${bookId}/${chapterId}/${targetBlock}`;
    if (targetScrolledRef.current === key) return;
    const node = articleRef.current?.querySelector<HTMLElement>(`[data-block="${targetBlock}"]`);
    if (!node) return;
    targetScrolledRef.current = key;
    const top = node.getBoundingClientRect().top + window.scrollY - Math.min(160, window.innerHeight * 0.2);
    window.scrollTo(0, Math.max(0, top));
    readyRef.current = true;
    updateRatio();
    const timer = window.setTimeout(() => {
      node.classList.add(styles.flash);
      window.setTimeout(() => node.classList.remove(styles.flash), 1700);
    }, 30);
    return () => window.clearTimeout(timer);
  }, [targetBlock, visible, chapter, bookId, chapterId, updateRatio]);

  useEffect(() => {
    if (targetBlock === null) targetScrolledRef.current = null;
  }, [targetBlock]);

  // 滚动时更新进度，并节流写入 localStorage
  useEffect(() => {
    let frame = 0;
    const onScroll = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        updateRatio();
        if (!readyRef.current || saveTimerRef.current !== null) return;
        saveTimerRef.current = window.setTimeout(() => {
          saveTimerRef.current = null;
          useProgressStore.getState().savePosition(bookId, chapterId, ratioRef.current);
        }, 700);
      });
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') saveNow();
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    window.addEventListener('pagehide', saveNow);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      window.removeEventListener('pagehide', saveNow);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (frame) window.cancelAnimationFrame(frame);
      saveNow();
    };
  }, [bookId, chapterId, updateRatio, saveNow]);

  // 字号变化后按当前阅读比例重新定位，避免阅读位置漂移
  useEffect(() => {
    if (prevFontRef.current === fontSize) return;
    prevFontRef.current = fontSize;
    if (!readyRef.current) return;
    const keep = ratioRef.current;
    const frame = window.requestAnimationFrame(() => {
      const article = articleRef.current;
      if (!article) return;
      const top = article.getBoundingClientRect().top + window.scrollY;
      const max = Math.max(1, article.offsetHeight - window.innerHeight);
      window.scrollTo(0, Math.max(0, top + keep * max));
      updateRatio();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [fontSize, updateRatio]);

  // 选中正文文字后浮出高亮 / 书签操作条
  useEffect(() => {
    const article = articleRef.current;
    if (!article) return;
    let timer = 0;
    const capture = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const activeSelection = window.getSelection();
        if (!activeSelection || activeSelection.isCollapsed || activeSelection.rangeCount === 0) {
          setSelection(null);
          return;
        }
        const range = activeSelection.getRangeAt(0);
        const startBlock = blockElementOf(range.startContainer);
        const endBlock = blockElementOf(range.endContainer);
        if (!startBlock || startBlock !== endBlock) {
          setSelection(null);
          return;
        }
        const paragraph = startBlock.querySelector('p');
        if (
          !paragraph ||
          !paragraph.contains(range.startContainer) ||
          !paragraph.contains(range.endContainer)
        ) {
          setSelection(null);
          return;
        }
        const text = range.toString();
        if (!text.trim()) {
          setSelection(null);
          return;
        }
        const before = document.createRange();
        before.selectNodeContents(paragraph);
        before.setEnd(range.startContainer, range.startOffset);
        const start = before.toString().length;
        const rect = range.getBoundingClientRect();
        setSelection({
          blockIndex: Number(startBlock.dataset.block),
          start,
          end: start + text.length,
          text,
          x: Math.min(Math.max(rect.left + rect.width / 2, 120), window.innerWidth - 120),
          y: Math.max(rect.top, 60),
        });
      }, 0);
    };
    const dismiss = () => {
      if (!document.querySelector('[data-mark-composer]')) setSelection(null);
    };
    article.addEventListener('mouseup', capture);
    article.addEventListener('touchend', capture);
    window.addEventListener('scroll', dismiss, { passive: true });
    return () => {
      window.clearTimeout(timer);
      article.removeEventListener('mouseup', capture);
      article.removeEventListener('touchend', capture);
      window.removeEventListener('scroll', dismiss);
    };
  }, [chapter]);

  // ← / → 切换上下章；其余全局快捷键由 App 统一处理
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      const ui = useUiStore.getState();
      if (ui.searchOpen || ui.marksOpen || ui.helpOpen) return;
      if (document.querySelector('[role="dialog"]')) return;
      if (event.key === 'ArrowLeft' && prevChapter) {
        event.preventDefault();
        saveNow();
        navigate(`/read/${bookId}/${prevChapter.id}`);
      } else if (event.key === 'ArrowRight' && nextChapter) {
        event.preventDefault();
        saveNow();
        navigate(`/read/${bookId}/${nextChapter.id}`);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [bookId, prevChapter, nextChapter, saveNow, navigate]);

  // Esc 关闭选中文字工具条与书签备注浮层
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setSelection(null);
      setComposer(null);
      window.getSelection()?.removeAllRanges();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  // 预取：进章后空闲时取下一章；读到中段后再补齐上一章，回看也无需等待
  useEffect(() => {
    if (!book || !chapter) return;
    const index = findChapterIndex(book, chapter.id);
    const next = book.chapters[index + 1];
    if (!next) return;
    const cancel = scheduleIdle(() => prefetchChapter(bookId, next.id), 1200);
    return cancel;
  }, [book, chapter, bookId]);

  useEffect(() => {
    if (!book || !chapter || ratio < 0.4) return;
    const index = findChapterIndex(book, chapter.id);
    const prev = book.chapters[index - 1];
    const next = book.chapters[index + 1];
    if (prev) prefetchChapter(bookId, prev.id);
    if (next) prefetchChapter(bookId, next.id);
  }, [book, chapter, ratio, bookId]);

  const overall = useMemo(() => {
    if (!book || !chapter || chapterIndex < 0) return 0;
    const total = totalWords(book) || 1;
    return clamp01((wordsBefore(book, chapterIndex) + chapter.words * ratio) / total);
  }, [book, chapter, chapterIndex, ratio]);

  const handleQuickBookmark = useCallback(
    (blockIndex: number, rect: DOMRect) => {
      if (!chapter) return;
      const existing = chapterMarks.find(
        (mark) => mark.kind === 'bookmark' && mark.blockIndex === blockIndex,
      );
      if (existing) {
        removeMark(existing.id);
        setComposer(null);
        return;
      }
      setSelection(null);
      setComposer({
        blockIndex,
        text: (chapter.blocks[blockIndex]?.v ?? '').slice(0, 180),
        x: Math.min(Math.max(rect.right + 12, 12), window.innerWidth - 312),
        y: Math.min(Math.max(rect.top - 12, 12), window.innerHeight - 230),
      });
    },
    [chapter, chapterMarks, removeMark],
  );

  const saveComposer = useCallback(
    (note: string) => {
      if (!composer || !chapter) return;
      addMark({
        kind: 'bookmark',
        bookId,
        bookTitle: book?.title ?? '',
        chapterId: chapter.id,
        chapterTitle: chapter.title,
        blockIndex: composer.blockIndex,
        start: 0,
        end: 0,
        text: composer.text,
        note,
      });
      setComposer(null);
    },
    [composer, chapter, addMark, bookId, book?.title],
  );

  const highlightSelection = useCallback(() => {
    if (!selection || !chapter) return;
    addMark({
      kind: 'highlight',
      bookId,
      bookTitle: book?.title ?? '',
      chapterId: chapter.id,
      chapterTitle: chapter.title,
      blockIndex: selection.blockIndex,
      start: selection.start,
      end: selection.end,
      text: selection.text,
      note: '',
    });
    window.getSelection()?.removeAllRanges();
    setSelection(null);
  }, [selection, chapter, addMark, bookId, book?.title]);

  const bookmarkSelection = useCallback(() => {
    if (!selection) return;
    setComposer({
      blockIndex: selection.blockIndex,
      text: selection.text.slice(0, 180),
      x: Math.min(Math.max(selection.x - 150, 12), window.innerWidth - 312),
      y: Math.min(Math.max(selection.y - 30, 12), window.innerHeight - 230),
    });
    window.getSelection()?.removeAllRanges();
    setSelection(null);
  }, [selection]);

  const clearSearch = () => {
    setSelection(null);
    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        next.delete('q');
        next.delete('p');
        return next;
      },
      { replace: true },
    );
  };

  const openToc = () => {
    setSettingsOpen(false);
    setTocOpen(true);
  };
  const openSettings = () => {
    setTocOpen(false);
    setSettingsOpen(true);
  };

  return (
    <div className={styles.reader}>
      <a className="skip-link" href="#reader-main">
        跳到正文
      </a>
      <header className={`${styles.topbar} print-hide`}>
        <div className={styles.barInner}>
          <div className={styles.barLeft}>
            <Link to={book ? `/book/${bookId}` : '/'} className={styles.iconBtn} aria-label="返回作品页">
              <Icon name="back" size={20} />
            </Link>
            <div className={styles.titles}>
              <span className={styles.bookName}>{book?.title ?? '听雨书斋'}</span>
              <span className={styles.chapterName}>{chapter?.title ?? '正在载入章节…'}</span>
            </div>
          </div>
          <div className={styles.barRight}>
            <span className={styles.percent}>全书 {formatPercent(overall, 1)}</span>
            <button type="button" className={styles.toolBtn} onClick={openSearch} aria-label="站内搜索">
              <Icon name="search" size={18} />
              <span>搜索</span>
            </button>
            <button
              type="button"
              className={styles.toolBtn}
              onClick={toggleMarks}
              aria-label="书签与高亮"
            >
              <Icon name="bookmark" size={18} />
              <span>书签</span>
            </button>
            <button type="button" className={styles.toolBtn} onClick={openToc} disabled={!book} aria-label="打开目录">
              <Icon name="list" size={18} />
              <span>目录</span>
            </button>
            <button
              type="button"
              className={styles.toolBtn}
              onClick={openSettings}
              aria-label="阅读设置"
            >
              <Icon name="sliders" size={18} />
              <span>设置</span>
            </button>
          </div>
        </div>
        <div
          className={styles.barProgress}
          role="progressbar"
          aria-label="全书阅读进度"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(overall * 100)}
        >
          <span style={{ width: `${overall * 100}%` }} />
        </div>
      </header>

      <p className="visually-hidden" role="status" aria-live="polite" aria-atomic="true">
        {announcement}
      </p>

      <main id="reader-main" className={styles.main} tabIndex={-1}>
        {bookState.error || (!bookState.loading && !book) ? (
          <div className={styles.statusWrap}>
            <ErrorView message={bookState.error?.message ?? '作品不存在'} onRetry={bookState.retry}>
              <Link className="btn" to="/">
                返回书架
              </Link>
            </ErrorView>
          </div>
        ) : chapterState.error ? (
          <div className={styles.statusWrap}>
            <ErrorView message={chapterState.error.message} onRetry={chapterState.retry}>
              <Link className="btn" to={`/book/${bookId}`}>
                返回目录
              </Link>
            </ErrorView>
          </div>
        ) : !book || !chapter ? (
          <ReaderSkeleton />
        ) : (
          <article className={styles.article} ref={articleRef} aria-labelledby="chapter-title">
            <header className={styles.chapterHead}>
              <p className={styles.chapterKicker}>{book.title}</p>
              <h1
                id="chapter-title"
                ref={chapterTitleRef}
                tabIndex={-1}
                className={styles.chapterTitle}
              >
                {chapter.title}
              </h1>
              <p className={styles.chapterMeta}>
                {kindLabel(chapter.kind) && <span className={styles.kindTag}>{kindLabel(chapter.kind)}</span>}
                <span>
                  第 {chapterIndex + 1} / {book.chapterCount} 篇
                </span>
                <span>{formatWords(chapter.words)}</span>
              </p>
              <span className={styles.chapterRule} aria-hidden="true" />
            </header>

            {query && (
              <div className={styles.searchBanner}>
                <Icon name="search" size={14} />
                <span>
                  正文检索「{query}」· 本章 {searchHitCount} 处命中
                </span>
                <button type="button" onClick={clearSearch}>
                  清除
                </button>
              </div>
            )}

            <ChapterBody
              blocks={chapter.blocks}
              visible={visible}
              query={query}
              highlights={highlights}
              bookmarks={bookmarkedBlocks}
              onBookmark={handleQuickBookmark}
            />

            {!done && <p className={styles.more}>正在载入后文…</p>}

            {done && (
              <>
                <nav className={`${styles.pager} print-hide`} aria-label="章节切换">
                  {prevChapter ? (
                    <Link
                      className={styles.pagerLink}
                      to={`/read/${book.id}/${prevChapter.id}`}
                      onClick={saveNow}
                      onPointerEnter={() => prefetchChapter(bookId, prevChapter.id)}
                      onFocus={() => prefetchChapter(bookId, prevChapter.id)}
                    >
                      <span className={styles.pagerLabel}>
                        <Icon name="arrow-left" size={15} />
                        上一章
                      </span>
                      <span className={styles.pagerTitle}>{prevChapter.title}</span>
                    </Link>
                  ) : (
                    <span className={styles.pagerEmpty}>已是第一章</span>
                  )}
                  {nextChapter ? (
                    <Link
                      className={`${styles.pagerLink} ${styles.pagerNext}`}
                      to={`/read/${book.id}/${nextChapter.id}`}
                      onClick={saveNow}
                      onPointerEnter={() => prefetchChapter(bookId, nextChapter.id)}
                      onFocus={() => prefetchChapter(bookId, nextChapter.id)}
                    >
                      <span className={styles.pagerLabel}>
                        下一章
                        <Icon name="arrow-right" size={15} />
                      </span>
                      <span className={styles.pagerTitle}>{nextChapter.title}</span>
                    </Link>
                  ) : (
                    <span className={styles.pagerEmpty}>已是最后一章</span>
                  )}
                </nav>
                <div className={`${styles.articleFoot} print-hide`}>
                  <Link to={`/book/${book.id}`}>返回作品目录</Link>
                  <span>全书 {formatPercent(overall, 1)}</span>
                </div>
              </>
            )}
          </article>
        )}
      </main>

      {book && (
        <TocDrawer book={book} currentChapterId={chapterId} open={tocOpen} onClose={() => setTocOpen(false)} />
      )}
      <SettingsSheet open={settingsOpen} onClose={() => setSettingsOpen(false)} />

      {selection && !composer && (
        <SelectionToolbar
          x={selection.x}
          y={selection.y}
          onHighlight={highlightSelection}
          onBookmark={bookmarkSelection}
        />
      )}
      {composer && (
        <MarkComposer
          x={composer.x}
          y={composer.y}
          excerpt={composer.text}
          onSave={saveComposer}
          onCancel={() => setComposer(null)}
        />
      )}
    </div>
  );
}
