import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useUiStore } from '../store/ui';
import {
  exportMarks,
  readerHrefFor,
  useMarksStore,
  type Mark,
} from '../store/bookmarks';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { useDialogFocus } from '../hooks/useDialogFocus';
import { Icon } from './Icon';
import styles from './BookmarkDrawer.module.css';

interface BookGroup {
  bookId: string;
  bookTitle: string;
  latest: number;
  marks: Mark[];
}

export function BookmarkDrawer() {
  const open = useUiStore((state) => state.marksOpen);
  const closeMarks = useUiStore((state) => state.closeMarks);
  const marks = useMarksStore((state) => state.marks);
  const removeMark = useMarksStore((state) => state.removeMark);
  const updateNote = useMarksStore((state) => state.updateNote);
  const clearAll = useMarksStore((state) => state.clearAll);

  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const panelRef = useRef<HTMLElement | null>(null);
  useBodyScrollLock(open);
  useDialogFocus(open, panelRef);

  useEffect(() => {
    if (!open) {
      setEditing(null);
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeMarks();
    };
    document.addEventListener('keydown', onKeyDown);
    const timer = window.setTimeout(() => panelRef.current?.focus(), 30);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      window.clearTimeout(timer);
    };
  }, [open, closeMarks]);

  const groups = useMemo(() => {
    const map = new Map<string, BookGroup>();
    for (const mark of marks) {
      let group = map.get(mark.bookId);
      if (!group) {
        group = { bookId: mark.bookId, bookTitle: mark.bookTitle, latest: 0, marks: [] };
        map.set(mark.bookId, group);
      }
      group.marks.push(mark);
      group.latest = Math.max(group.latest, mark.createdAt);
    }
    for (const group of map.values()) {
      group.marks.sort((a, b) => b.createdAt - a.createdAt);
    }
    return [...map.values()].sort((a, b) => b.latest - a.latest);
  }, [marks]);

  const bookmarkCount = marks.filter((mark) => mark.kind === 'bookmark').length;
  const highlightCount = marks.length - bookmarkCount;

  if (!open) return null;

  const startEdit = (mark: Mark) => {
    setEditing(mark.id);
    setDraft(mark.note);
  };

  const saveNote = () => {
    if (!editing) return;
    updateNote(editing, draft.trim());
    setEditing(null);
    setDraft('');
  };

  return (
    <div className={styles.root}>
      <button
        type="button"
        className={styles.backdrop}
        onClick={closeMarks}
        aria-label="关闭书签"
        tabIndex={-1}
      />
      <aside
        ref={panelRef}
        className={styles.panel}
        role="dialog"
        aria-modal="true"
        aria-label="书签与高亮"
        tabIndex={-1}
      >
        <header className={styles.header}>
          <div>
            <p className={styles.kicker}>本地收藏</p>
            <h2 className={styles.title}>书签与高亮</h2>
            <p className={styles.meta}>
              共 {marks.length} 条 · 书签 {bookmarkCount} · 高亮 {highlightCount}
            </p>
          </div>
          <button type="button" className={styles.close} onClick={closeMarks} aria-label="关闭书签">
            <Icon name="close" size={18} />
          </button>
        </header>

        <div className={styles.toolbar}>
          <button
            type="button"
            className={styles.tool}
            onClick={() => exportMarks(marks)}
            disabled={!marks.length}
          >
            <Icon name="download" size={15} />
            导出 JSON
          </button>
          <button
            type="button"
            className={`${styles.tool} ${styles.danger}`}
            onClick={() => {
              if (marks.length && window.confirm('确定清空全部书签与高亮？此操作不可撤销。')) {
                clearAll();
                setEditing(null);
              }
            }}
            disabled={!marks.length}
          >
            <Icon name="trash" size={15} />
            清空
          </button>
        </div>

        <div className={styles.body}>
          {marks.length === 0 ? (
            <div className={styles.empty}>
              <Icon name="bookmark" size={26} />
              <p>还没有书签或高亮。</p>
              <p className={styles.emptyHint}>
                阅读时把鼠标移到段落上，点左侧的书签按钮即可收藏；选中文字后还可以高亮保存。
              </p>
            </div>
          ) : (
            groups.map((group) => (
              <section key={group.bookId} className={styles.group}>
                <h3 className={styles.groupTitle}>
                  <span>{group.bookTitle}</span>
                  <span className={styles.groupCount}>{group.marks.length}</span>
                </h3>
                {group.marks.map((mark) => (
                  <article key={mark.id} className={styles.item}>
                    <div className={styles.itemHead}>
                      <span
                        className={`${styles.kind} ${mark.kind === 'highlight' ? styles.kindHighlight : ''}`}
                      >
                        {mark.kind === 'bookmark' ? '书签' : '高亮'}
                      </span>
                      <Link className={styles.jump} to={readerHrefFor(mark)} onClick={closeMarks}>
                        {mark.chapterTitle}
                      </Link>
                      <span className={styles.block}>第 {mark.blockIndex + 1} 段</span>
                      <div className={styles.itemActions}>
                        <button
                          type="button"
                          aria-label="编辑备注"
                          title="编辑备注"
                          onClick={() => startEdit(mark)}
                        >
                          <Icon name="pencil" size={15} />
                        </button>
                        <button
                          type="button"
                          aria-label="删除"
                          title="删除"
                          onClick={() => removeMark(mark.id)}
                        >
                          <Icon name="trash" size={15} />
                        </button>
                      </div>
                    </div>

                    <blockquote className={styles.excerpt}>{mark.text}</blockquote>

                    {editing === mark.id ? (
                      <div className={styles.noteEdit}>
                        <textarea
                          value={draft}
                          onChange={(event) => setDraft(event.target.value)}
                          rows={2}
                          autoFocus
                          placeholder="写点备注…"
                        />
                        <div className={styles.noteActions}>
                          <button type="button" className={styles.save} onClick={saveNote}>
                            保存
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditing(null);
                              setDraft('');
                            }}
                          >
                            取消
                          </button>
                        </div>
                      </div>
                    ) : (
                      mark.note && <p className={styles.note}>{mark.note}</p>
                    )}
                  </article>
                ))}
              </section>
            ))
          )}
        </div>

        <footer className={styles.footer}>
          <span>
            <kbd>b</kbd> 开关抽屉
          </span>
          <span>
            <kbd>Esc</kbd> 关闭
          </span>
        </footer>
      </aside>
    </div>
  );
}
