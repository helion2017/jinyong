import { useEffect, useRef } from 'react';
import { useUiStore } from '../store/ui';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { useDialogFocus } from '../hooks/useDialogFocus';
import { Icon } from './Icon';
import styles from './HelpPanel.module.css';

const GROUPS = [
  {
    title: '站内搜索',
    items: [
      { keys: ['Ctrl / ⌘', 'K'], label: '打开命令面板，搜书名、篇名或正文' },
      { keys: ['↑', '↓'], label: '在结果之间移动' },
      { keys: ['↵'], label: '打开选中的作品、篇目或命中段落' },
    ],
  },
  {
    title: '阅读器',
    items: [
      { keys: ['←', '→'], label: '上一章 / 下一章' },
      { keys: ['j', 'k'], label: '目录打开时上下移动' },
      { keys: ['↵'], label: '目录中打开选中章节' },
    ],
  },
  {
    title: '书签与高亮',
    items: [
      { keys: ['b'], label: '打开 / 关闭书签抽屉' },
      { keys: ['鼠标'], label: '移到段落左侧点书签按钮，可写备注' },
      { keys: ['选中'], label: '选中正文文字后点浮出的「高亮」' },
    ],
  },
  {
    title: '通用',
    items: [
      { keys: ['?'], label: '打开 / 关闭本帮助' },
      { keys: ['Esc'], label: '关闭最上层浮层' },
    ],
  },
];

export function HelpPanel() {
  const open = useUiStore((state) => state.helpOpen);
  const closeHelp = useUiStore((state) => state.closeHelp);
  const panelRef = useRef<HTMLElement | null>(null);
  useBodyScrollLock(open);
  useDialogFocus(open, panelRef);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeHelp();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, closeHelp]);

  if (!open) return null;

  return (
    <div className={styles.root}>
      <button
        type="button"
        className={styles.backdrop}
        onClick={closeHelp}
        aria-label="关闭快捷键帮助"
        tabIndex={-1}
      />
      <section ref={panelRef} className={styles.panel} role="dialog" aria-modal="true" aria-label="键盘快捷键">
        <header className={styles.header}>
          <div>
            <p className={styles.kicker}>Keyboard</p>
            <h2 className={styles.title}>键盘快捷键</h2>
          </div>
          <button type="button" className={styles.close} onClick={closeHelp} aria-label="关闭帮助">
            <Icon name="close" size={18} />
          </button>
        </header>

        <div className={styles.body}>
          {GROUPS.map((group) => (
            <section key={group.title} className={styles.group}>
              <h3 className={styles.groupTitle}>{group.title}</h3>
              <dl className={styles.list}>
                {group.items.map((item) => (
                  <div key={item.label} className={styles.row}>
                    <dt className={styles.keys}>
                      {item.keys.map((key) => (
                        <kbd key={key}>{key}</kbd>
                      ))}
                    </dt>
                    <dd className={styles.label}>{item.label}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>

        <footer className={styles.footer}>
          <span>
            按 <kbd>?</kbd> 或 <kbd>Esc</kbd> 关闭
          </span>
        </footer>
      </section>
    </div>
  );
}
