import { Link } from 'react-router-dom';
import { getCatalog } from '../api/data';
import type { BookSummary } from '../types';
import type { ReadingPosition } from '../store/progress';
import { useAsync } from '../hooks/useAsync';
import { useProgressStore } from '../store/progress';
import { bookProgress } from '../lib/progress';
import { formatCount, formatPercent, formatWords } from '../lib/format';
import { BookCard } from '../components/BookCard';
import { ErrorView, LoadingView } from '../components/StatusView';
import { Icon } from '../components/Icon';
import styles from './ShelfPage.module.css';

function scrollToShelf() {
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  document.getElementById('shelf')?.scrollIntoView({
    behavior: reduce ? 'auto' : 'smooth',
    block: 'start',
  });
}

export default function ShelfPage() {
  const { data, error, loading, retry } = useAsync(getCatalog, []);
  const positions = useProgressStore((state) => state.positions);

  if (loading) return <LoadingView label="正在整理书架…" />;
  if (error || !data) {
    return <ErrorView message={error?.message ?? '书架数据缺失'} onRetry={retry} />;
  }

  const author = data.authors[0];
  if (!author) {
    return <ErrorView message="书目数据为空" />;
  }

  const authorStats = (item: typeof author) => ({
    books: item.books.length,
    chapters: item.books.reduce((sum, book) => sum + book.chapterCount, 0),
    words: item.books.reduce((sum, book) => sum + book.wordCount, 0),
  });
  const stats = authorStats(author);

  const allBooks = data.authors.flatMap((item) => item.books);
  const recent = allBooks
    .map((book) => ({ book, position: positions[book.id] }))
    .filter((item): item is { book: BookSummary; position: ReadingPosition } => Boolean(item.position))
    .sort((a, b) => b.position.updatedAt - a.position.updatedAt)[0];

  const recentChapterIndex = recent
    ? recent.book.chapters.findIndex((chapter) => chapter.id === recent.position.chapterId)
    : -1;
  const recentProgress = recent ? bookProgress(recent.book, recent.position) : null;

  const renderGroups = (item: typeof author) =>
    item.groups.map((group) => {
      const books = group.bookIds
        .map((bookId) => item.books.find((book) => book.id === bookId))
        .filter((book): book is BookSummary => Boolean(book));
      if (books.length === 0) return null;
      return (
        <section key={group.id} className={styles.group}>
          <header className={styles.groupHead}>
            <h3>{group.name}</h3>
            <span className={styles.groupCount}>{books.length} 部</span>
            <span className={styles.rule} aria-hidden="true" />
          </header>
          <div className={styles.grid}>
            {books.map((book) => (
              <BookCard
                key={book.id}
                book={book}
                authorName={item.name}
                progress={bookProgress(book, positions[book.id])}
              />
            ))}
          </div>
        </section>
      );
    });

  return (
    <div className={styles.page}>
      <section className={`container ${styles.hero}`}>
        <div className={styles.heroMain}>
          <p className={styles.eyebrow}>金庸 · 世纪新修版</p>
          <h1 className={styles.couplet}>
            <span>飞雪连天射白鹿</span>
            <span className={styles.coupletSecond}>笑书神侠倚碧鸳</span>
          </h1>
          <p className={styles.lede}>{author.bio}</p>
          <dl className={styles.stats}>
            <div>
              <dt>作品</dt>
              <dd>
                {formatCount(stats.books)}
                <small>部</small>
              </dd>
            </div>
            <div>
              <dt>章节</dt>
              <dd>
                {formatCount(stats.chapters)}
                <small>章</small>
              </dd>
            </div>
            <div>
              <dt>字数</dt>
              <dd>
                {(stats.words / 10000).toFixed(1)}
                <small>万字</small>
              </dd>
            </div>
          </dl>
          <div className={styles.heroActions}>
            <Link className="btn btn-primary" to={`/author/${author.id}`}>
              作者与作品
              <Icon name="chevron-right" size={15} />
            </Link>
            <button type="button" className="btn" onClick={scrollToShelf}>
              浏览书架
            </button>
          </div>
        </div>

        <aside className={styles.resume}>
          {recent && recentProgress !== null ? (
            <>
              <p className={styles.resumeKicker}>接着上次</p>
              <h2 className={styles.resumeTitle}>{recent.book.title}</h2>
              <p className={styles.resumeMeta}>
                {recentChapterIndex >= 0
                  ? `第 ${recentChapterIndex + 1} / ${recent.book.chapterCount} 章`
                  : '继续阅读'}
                <span className={styles.resumePercent}>全书 {formatPercent(recentProgress, 1)}</span>
              </p>
              <span className={styles.resumeTrack}>
                <span style={{ width: `${Math.max(2, recentProgress * 100)}%` }} />
              </span>
              <Link
                className={`btn btn-primary ${styles.resumeButton}`}
                to={`/read/${recent.book.id}/${recent.position.chapterId}`}
              >
                继续阅读
              </Link>
              <p className={styles.resumeChapter}>
                {recent.book.chapters[recentChapterIndex]?.title ?? ''}
              </p>
            </>
          ) : (
            <>
              <p className={styles.resumeKicker}>开始阅读</p>
              <h2 className={styles.resumeTitle}>射雕英雄传</h2>
              <p className={styles.resumeMeta}>从风雪惊变的牛家村开始，走进金庸的江湖。</p>
              <Link className={`btn btn-primary ${styles.resumeButton}`} to="/book/shediao">
                打开作品
              </Link>
              <p className={styles.resumeChapter}>阅读进度会自动保存在本地。</p>
            </>
          )}
        </aside>
      </section>

      <div id="shelf" className={`container ${styles.shelf}`}>
        <div className={styles.shelfHead}>
          <h2>书架</h2>
          <span>{formatWords(stats.words)}</span>
        </div>
        {renderGroups(author)}
      </div>

      {data.authors.slice(1).map((item) => (
        <div key={item.id} id={`shelf-${item.id}`} className={`container ${styles.shelf}`}>
          <div className={styles.shelfHead}>
            <h2>{item.name}作品</h2>
            <span>{formatWords(authorStats(item).words)}</span>
          </div>
          {renderGroups(item)}
        </div>
      ))}
    </div>
  );
}
