import { useEffect } from 'react';
import { useUiStore } from '../store/ui';

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.tagName === 'INPUT' ||
    target.tagName === 'TEXTAREA' ||
    target.tagName === 'SELECT' ||
    target.isContentEditable
  );
}

/** 全站快捷键：Ctrl/Cmd+K 搜索、b 书签、? 帮助、Esc 关闭浮层 */
export function useGlobalShortcuts(): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const mod = event.ctrlKey || event.metaKey;
      if (mod && (event.key === 'k' || event.key === 'K')) {
        event.preventDefault();
        useUiStore.getState().toggleSearch();
        return;
      }
      if (event.defaultPrevented || isTyping(event.target)) return;
      if (event.altKey || mod) return;
      const ui = useUiStore.getState();

      if (event.key === 'b' || event.key === 'B') {
        // 目录、设置等其它浮层打开时，把按键留给它们
        if (!ui.marksOpen && document.querySelector('[role="dialog"]')) return;
        event.preventDefault();
        ui.toggleMarks();
      } else if (event.key === '?') {
        event.preventDefault();
        ui.toggleHelp();
      } else if (event.key === 'Escape') {
        ui.closeAll();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);
}
