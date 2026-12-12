import { Suspense, lazy, useEffect } from 'react';
import { Route, Routes } from 'react-router-dom';
import { SiteLayout } from './components/SiteLayout';
import { LockScreen } from './components/LockScreen';
import { LoadingView } from './components/StatusView';
import { useGlobalShortcuts } from './hooks/useGlobalShortcuts';
import { useAuthStore } from './store/auth';
import { useSettingsStore } from './store/settings';
import { useUiStore } from './store/ui';
import { scheduleIdle } from './lib/idle';

// 路由级代码分割：首屏只加载书架所需代码，其余页面按需下载
const ShelfPage = lazy(() => import('./pages/ShelfPage'));
const AuthorPage = lazy(() => import('./pages/AuthorPage'));
const BookPage = lazy(() => import('./pages/BookPage'));
const ReaderPage = lazy(() => import('./pages/ReaderPage'));
const NotFoundPage = lazy(() => import('./pages/NotFoundPage'));

// 浮层体积不小，等用户真正打开时再加载
const SearchPalette = lazy(() =>
  import('./components/SearchPalette').then((module) => ({ default: module.SearchPalette })),
);
const BookmarkDrawer = lazy(() =>
  import('./components/BookmarkDrawer').then((module) => ({ default: module.BookmarkDrawer })),
);
const HelpPanel = lazy(() =>
  import('./components/HelpPanel').then((module) => ({ default: module.HelpPanel })),
);

export default function App() {
  const theme = useSettingsStore((state) => state.theme);
  const fontSize = useSettingsStore((state) => state.fontSize);
  const authStatus = useAuthStore((state) => state.status);
  const restore = useAuthStore((state) => state.restore);
  const searchOpen = useUiStore((state) => state.searchOpen);
  const marksOpen = useUiStore((state) => state.marksOpen);
  const helpOpen = useUiStore((state) => state.helpOpen);
  useGlobalShortcuts();

  // 解锁前不渲染任何数据页面，避免未解密就发起正文/索引请求
  const unlocked = authStatus === 'unlocked';

  useEffect(() => {
    void restore();
  }, [restore]);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme;
    const background = getComputedStyle(root).getPropertyValue('--bg').trim();
    let meta = document.querySelector('meta[name="theme-color"]');
    if (!meta) {
      meta = document.createElement('meta');
      meta.setAttribute('name', 'theme-color');
      document.head.appendChild(meta);
    }
    meta.setAttribute('content', background || '#faf8f3');
  }, [theme]);

  useEffect(() => {
    document.documentElement.style.setProperty('--reader-font-size', `${fontSize}px`);
  }, [fontSize]);

  // 首屏稳定后再空闲加载浮层代码，保证 Ctrl+K / b / ? 第一次按下就能即时响应
  useEffect(() => {
    const cancel = scheduleIdle(() => {
      void import('./components/SearchPalette');
      void import('./components/BookmarkDrawer');
      void import('./components/HelpPanel');
    }, 3000);
    return cancel;
  }, []);

  return (
    <>
      {unlocked ? (
        <Suspense fallback={<LoadingView label="正在开卷…" />}>
          <Routes>
            <Route element={<SiteLayout />}>
              <Route index element={<ShelfPage />} />
              <Route path="author/:authorId" element={<AuthorPage />} />
              <Route path="book/:bookId" element={<BookPage />} />
              <Route path="*" element={<NotFoundPage />} />
            </Route>
            <Route path="read/:bookId/:chapterId" element={<ReaderPage />} />
          </Routes>
        </Suspense>
      ) : (
        <LockScreen />
      )}
      {unlocked && (
        <Suspense fallback={null}>
          {searchOpen && <SearchPalette />}
          {marksOpen && <BookmarkDrawer />}
          {helpOpen && <HelpPanel />}
        </Suspense>
      )}
    </>
  );
}
