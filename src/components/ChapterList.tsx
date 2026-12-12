import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { BookSummary } from '../types';
import { formatWords, kindLabel } from '../lib/format';
import { Icon } from './Icon';
import styles from './ChapterList.module.css';

interface ChapterListProps {
  book: BookSummary;
  currentChapterId?: string;
  variant?: 'page' | 'drawer';
  onNavigate?: () => void;
  /** 抽屉中使用 j / k 在目录内移动，回车打开 */
  keyboardNav?: boolean;
}

export function ChapterList({
  book,
  currentChapterId,
  variant = 'page',
  onNavigate,
  keyboardNav = false,
}: ChapterListProps) {
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(-1);
  const currentRef = useRef<HTMLAnchorElement | null>(null);
  const rowRefs = useRef<Array<HTMLAnchorElement | null>>([]);
  const navigate = useNavigate();

  const filtered = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    const items = book.chapters.map((chapter, index) => ({ chapter, index }));
    if (!keyword) return items;
    return items.filter(({ chapter }) => chapter.title.toLowerCase().includes(keyword));
  }, [book.chapters, query]);

  useEffect(() => {
    if (variant !== 'drawer' || !currentChapterId) return;
    const timer = window.setTimeout(() => {
      currentRef.current?.scrollIntoView({ block: 'center' });
    }, 80);
    return () => window.clearTimeout(timer);
  }, [variant, currentChapterId, query]);

  useEffect(() => {
    if (!keyboardNav) {
      setCursor(-1);
      return;
    }
    const index = filtered.findIndex(({ chapter }) => chapter.id === currentChapterId);
    setCursor(index >= 0 ? index : 0);
  }, [keyboardNav, filtered, currentChapterId]);

  useEffect(() => {
    if (!keyboardNav || cursor < 0) return;
    rowRefs.current[cursor]?.scrollIntoView({ block: 'nearest' });
  }, [cursor, keyboardNav]);

  useEffect(() => {
    if (!keyboardNav) return;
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
      const key = event.key;
      if (key === 'j' || key === 'J' || key === 'ArrowDown') {
        event.preventDefault();
        setCursor((value) => Math.min(filtered.length - 1, Math.max(0, value) + 1));
      } else if (key === 'k' || key === 'K' || key === 'ArrowUp') {
        event.preventDefault();
        setCursor((value) => Math.max(0, value - 1));
      } else if (key === 'Enter') {
        const item = filtered[cursor];
        if (!item) return;
        event.preventDefault();
        onNavigate?.();
        navigate(`/read/${book.id}/${item.chapter.id}`);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [keyboardNav, filtered, cursor, book.id, navigate, onNavigate]);

  return (
    <div className={`${styles.wrap} ${variant === 'drawer' ? styles.drawer : styles.page}`}>
      <div className={styles.toolbar}>
        <label className={styles.searchBox}>
          <Icon name="search" size={15} />
          <span className="visually-hidden">筛选章节</span>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索章节标题"
            type="search"
            autoComplete="off"
          />
          {query && (
            <button type="button" className={styles.clear} onClick={() => setQuery('')} aria-label="清空筛选">
              <Icon name="close" size={13} />
            </button>
          )}
        </label>
        <span className={styles.count} aria-live="polite">
          {filtered.length} / {book.chapters.length}
        </span>
      </div>

      {filtered.length === 0 ? (
        <p className={styles.empty}>没有找到匹配「{query.trim()}」的章节</p>
      ) : (
        <ol className={styles.list}>
          {filtered.map(({ chapter, index }, filteredIndex) => {
            const active = chapter.id === currentChapterId;
            const badge = kindLabel(chapter.kind);
            return (
              <li key={chapter.id}>
                <Link
                  ref={(element) => {
                    rowRefs.current[filteredIndex] = element;
                    if (active) currentRef.current = element;
                  }}
                  to={`/read/${book.id}/${chapter.id}`}
                  className={`${styles.row} ${active ? styles.current : ''} ${
                    keyboardNav && cursor === filteredIndex ? styles.cursor : ''
                  }`}
                  aria-current={active ? 'true' : undefined}
                  onClick={onNavigate}
                >
                  <span className={styles.num}>{String(index + 1).padStart(2, '0')}</span>
                  <span className={styles.title}>
                    {chapter.title}
                    {active && <span className={styles.reading}>在读</span>}
                  </span>
                  {badge && <span className={styles.badge}>{badge}</span>}
                  <span className={styles.words}>{formatWords(chapter.words)}</span>
                </Link>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
