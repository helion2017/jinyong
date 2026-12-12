import { useEffect, useState } from 'react';
import { Icon } from './Icon';
import styles from './ReaderMarks.module.css';

interface SelectionToolbarProps {
  x: number;
  y: number;
  onHighlight: () => void;
  onBookmark: () => void;
}

export function SelectionToolbar({ x, y, onHighlight, onBookmark }: SelectionToolbarProps) {
  return (
    <div className={styles.toolbar} style={{ left: x, top: y }} role="toolbar" aria-label="选中文字操作">
      <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={onHighlight}>
        <Icon name="highlight" size={14} />
        高亮
      </button>
      <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={onBookmark}>
        <Icon name="bookmark" size={14} />
        书签
      </button>
    </div>
  );
}

interface MarkComposerProps {
  x: number;
  y: number;
  excerpt: string;
  onSave: (note: string) => void;
  onCancel: () => void;
}

export function MarkComposer({ x, y, excerpt, onSave, onCancel }: MarkComposerProps) {
  const [note, setNote] = useState('');

  useEffect(() => {
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('[data-mark-composer]')) return;
      onCancel();
    };
    document.addEventListener('mousedown', onPointerDown, true);
    return () => document.removeEventListener('mousedown', onPointerDown, true);
  }, [onCancel]);

  return (
    <div
      className={styles.composer}
      style={{ left: x, top: y }}
      role="dialog"
      aria-label="添加段落书签"
      data-mark-composer="true"
    >
      <p className={styles.composerTitle}>添加书签</p>
      <p className={styles.excerpt}>{excerpt || '（空段落）'}</p>
      <textarea
        value={note}
        onChange={(event) => setNote(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.stopPropagation();
            onCancel();
          } else if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
            onSave(note);
          }
        }}
        rows={3}
        autoFocus
        placeholder="备注（可选）"
        aria-label="书签备注"
      />
      <div className={styles.composerActions}>
        <button type="button" className={styles.primary} onClick={() => onSave(note)}>
          保存书签
        </button>
        <button type="button" onClick={onCancel}>
          取消
        </button>
      </div>
    </div>
  );
}
