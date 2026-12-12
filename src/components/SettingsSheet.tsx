import { useEffect, useRef } from 'react';
import {
  FONT_SIZE_MAX,
  FONT_SIZE_MIN,
  THEMES,
  useSettingsStore,
  type ThemeId,
} from '../store/settings';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { useDialogFocus } from '../hooks/useDialogFocus';
import { Icon } from './Icon';
import styles from './SettingsSheet.module.css';

interface SettingsSheetProps {
  open: boolean;
  onClose: () => void;
}

export function SettingsSheet({ open, onClose }: SettingsSheetProps) {
  const theme = useSettingsStore((state) => state.theme);
  const fontSize = useSettingsStore((state) => state.fontSize);
  const setTheme = useSettingsStore((state) => state.setTheme);
  const stepFontSize = useSettingsStore((state) => state.stepFontSize);
  const panelRef = useRef<HTMLElement | null>(null);
  useBodyScrollLock(open);
  useDialogFocus(open, panelRef);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className={styles.root}>
      <button type="button" className={styles.backdrop} onClick={onClose} aria-label="关闭设置" tabIndex={-1} />
      <section ref={panelRef} className={styles.panel} role="dialog" aria-modal="true" aria-label="阅读设置">
        <header className={styles.header}>
          <h2>阅读设置</h2>
          <button type="button" className={styles.close} onClick={onClose} aria-label="关闭设置">
            <Icon name="close" size={17} />
          </button>
        </header>

        <div className={styles.group}>
          <span className={styles.label}>字号</span>
          <div className={styles.stepper}>
            <button
              type="button"
              onClick={() => stepFontSize(-1)}
              disabled={fontSize <= FONT_SIZE_MIN}
              aria-label="减小字号"
            >
              A−
            </button>
            <span className={styles.value} aria-live="polite">
              {fontSize}px
            </span>
            <button
              type="button"
              onClick={() => stepFontSize(1)}
              disabled={fontSize >= FONT_SIZE_MAX}
              aria-label="增大字号"
            >
              A＋
            </button>
          </div>
        </div>

        <div className={styles.group}>
          <span className={styles.label}>主题</span>
          <div className={styles.themes}>
            {THEMES.map((item) => {
              const active = item.id === theme;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`${styles.theme} ${active ? styles.active : ''}`}
                  onClick={() => setTheme(item.id as ThemeId)}
                  aria-pressed={active}
                >
                  <span className={styles.dot} style={{ background: item.bg, color: item.ink }}>
                    文
                  </span>
                  <span className={styles.themeName}>
                    {item.name}
                    {active && <Icon name="check" size={13} className={styles.check} />}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <p className={styles.tip}>字号与主题会自动保存，下次打开继续生效。</p>
      </section>
    </div>
  );
}
