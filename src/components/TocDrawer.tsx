import { useEffect, useRef } from 'react';
import type { BookSummary } from '../types';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { useDialogFocus } from '../hooks/useDialogFocus';
import { ChapterList } from './ChapterList';
import { Icon } from './Icon';
import { formatCount } from '../lib/format';
import styles from './TocDrawer.module.css';

interface TocDrawerProps {
  book: BookSummary;
  currentChapterId?: string;
  open: boolean;
  onClose: () => void;
}

export function TocDrawer({ book, currentChapterId, open, onClose }: TocDrawerProps) {
  const panelRef = useRef<HTMLElement | null>(null);
  useBodyScrollLock(open);
  useDialogFocus(open, panelRef);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    const timer = window.setTimeout(() => panelRef.current?.focus(), 30);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      window.clearTimeout(timer);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className={styles.root}>
      <button type="button" className={styles.backdrop} onClick={onClose} aria-label="关闭目录" tabIndex={-1} />
      <aside
        ref={panelRef}
        className={styles.panel}
        role="dialog"
        aria-modal="true"
        aria-label={`《${book.title}》目录`}
        tabIndex={-1}
      >
        <header className={styles.header}>
          <div>
            <p className={styles.kicker}>目录</p>
            <h2 className={styles.bookTitle}>{book.title}</h2>
            <p className={styles.meta}>
              共 {formatCount(book.chapterCount)} 章 · j / k 选择 · ↵ 打开
            </p>
          </div>
          <button type="button" className={styles.close} onClick={onClose} aria-label="关闭目录">
            <Icon name="close" size={18} />
          </button>
        </header>
        <div className={styles.body}>
          <ChapterList
            book={book}
            currentChapterId={currentChapterId}
            variant="drawer"
            onNavigate={onClose}
            keyboardNav
          />
        </div>
      </aside>
    </div>
  );
}
