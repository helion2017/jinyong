import { Link, useParams } from 'react-router-dom';
import { getCatalog } from '../api/data';
import type { BookSummary } from '../types';
import { useAsync } from '../hooks/useAsync';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { useProgressStore } from '../store/progress';
import { bookProgress } from '../lib/progress';
import { formatCount, formatPercent, formatWords } from '../lib/format';
import { ErrorView, LoadingView } from '../components/StatusView';
import { Icon } from '../components/Icon';
import styles from './AuthorPage.module.css';

export default function AuthorPage() {
  const { authorId = '' } = useParams();
  const { data, error, loading, retry } = useAsync(getCatalog, []);
  const positions = useProgressStore((state) => state.positions);
  const author = data?.authors.find((item) => item.id === authorId);
  useDocumentTitle(author?.name);

  if (loading) return <LoadingView label="正在展卷…" />;
  if (error || !data) {
    return <ErrorView message={error?.message ?? '作者数据缺失'} onRetry={retry} />;
  }
  if (!author) {
    return (
      <ErrorView message={`没有找到作者「${authorId}」`}>
        <Link className="btn" to="/">
          返回书架
        </Link>
      </ErrorView>
    );
  }

  return (
    <div className={`container ${styles.page}`}>
      <nav className={styles.breadcrumb} aria-label="面包屑">
        <Link to="/">书架</Link>
        <Icon name="chevron-right" size={13} />
        <span aria-current="page">{author.name}</span>
      </nav>

      <header className={styles.hero}>
        <div className={styles.stamp} aria-hidden="true">
          {[...author.name].map((char) => (
            <span key={char}>{char}</span>
          ))}
        </div>
        <div className={styles.intro}>
          <p className={styles.eyebrow}>作者</p>
          <h1 className={styles.name}>{author.name}</h1>
          <p className={styles.bio}>{author.bio}</p>
          <div className={styles.facts}>
            <span className="chip">{formatCount(author.books.length)} 部作品</span>
            <span className="chip">
              {formatCount(author.books.reduce((sum, book) => sum + book.chapterCount, 0))} 章
            </span>
            <span className="chip">
              {formatWords(author.books.reduce((sum, book) => sum + book.wordCount, 0))}
            </span>
          </div>
        </div>
      </header>

      {author.groups.map((group) => {
        const books = group.bookIds
          .map((bookId) => author.books.find((book) => book.id === bookId))
          .filter((book): book is BookSummary => Boolean(book));
        if (books.length === 0) return null;
        return (
          <section key={group.id} className={styles.group}>
            <header className={styles.groupHead}>
              <h2>{group.name}</h2>
              <span>{books.length} 部</span>
              <span className={styles.rule} aria-hidden="true" />
            </header>
            <ul className={styles.list}>
              {books.map((book) => {
                const progress = bookProgress(book, positions[book.id]);
                return (
                  <li key={book.id}>
                    <Link to={`/book/${book.id}`} className={styles.row}>
                      <span className={styles.order}>{String(book.seriesOrder).padStart(2, '0')}</span>
                      <span className={styles.rowMain}>
                        <span className={styles.rowTitle}>
                          {book.title}
                          <span className={styles.year}>{book.yearText}</span>
                        </span>
                        <span className={styles.rowDesc}>{book.description}</span>
                      </span>
                      <span className={styles.rowMeta}>
                        <span>{book.chapterCount} 章</span>
                        <span>{formatWords(book.wordCount)}</span>
                      </span>
                      <span className={styles.rowProgress}>
                        {progress === null ? (
                          <span className={styles.unread}>未读</span>
                        ) : (
                          <span className={styles.read}>{formatPercent(progress)}</span>
                        )}
                      </span>
                      <Icon name="chevron-right" size={16} className={styles.arrow} />
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
