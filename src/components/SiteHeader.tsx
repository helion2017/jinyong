import { NavLink, Link } from 'react-router-dom';
import { useUiStore } from '../store/ui';
import { Icon } from './Icon';
import styles from './SiteHeader.module.css';

export function SiteHeader() {
  const openSearch = useUiStore((state) => state.openSearch);
  const toggleMarks = useUiStore((state) => state.toggleMarks);

  return (
    <header className={`${styles.header} print-hide`}>
      <div className={`container ${styles.inner}`}>
        <Link to="/" className={styles.brand}>
          <span className={styles.seal}>雨</span>
          <span className={styles.brandText}>
            <strong>听雨书斋</strong>
            <small>金庸 · 鲁迅 作品阅读</small>
          </span>
        </Link>
        <div className={styles.actions}>
          <nav className={styles.nav} aria-label="主导航">
            <NavLink to="/" end className={({ isActive }) => `${styles.link} ${isActive ? styles.active : ''}`}>
              书架
            </NavLink>
            <NavLink
              to="/author/jinyong"
              className={({ isActive }) => `${styles.link} ${isActive ? styles.active : ''}`}
            >
              金庸
            </NavLink>
            <NavLink
              to="/author/luxun"
              className={({ isActive }) => `${styles.link} ${isActive ? styles.active : ''}`}
            >
              鲁迅
            </NavLink>
          </nav>
          <button
            type="button"
            className={styles.searchBtn}
            onClick={openSearch}
            aria-label="站内搜索（Ctrl 或 ⌘ + K）"
          >
            <Icon name="search" size={15} />
            <span className={styles.searchLabel}>搜索</span>
            <kbd className={styles.kbd}>Ctrl K</kbd>
          </button>
          <button
            type="button"
            className={styles.iconAction}
            onClick={toggleMarks}
            aria-label="书签与高亮"
            title="书签与高亮（b）"
          >
            <Icon name="bookmark" size={17} />
          </button>
        </div>
      </div>
    </header>
  );
}
