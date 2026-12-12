import { Link } from 'react-router-dom';
import type { BookSummary } from '../types';
import { formatPercent, formatWords } from '../lib/format';
import { BookCover } from './BookCover';
import styles from './BookCard.module.css';

interface BookCardProps {
  book: BookSummary;
  progress: number | null;
  authorName?: string;
}

export function BookCard({ book, progress, authorName }: BookCardProps) {
  return (
    <Link to={`/book/${book.id}`} className={styles.card}>
      <div className={styles.coverCol}>
        <BookCover book={book} authorName={authorName} size="sm" />
      </div>
      <div className={styles.body}>
        <div className={styles.top}>
          <span className={styles.order}>{String(book.seriesOrder).padStart(2, '0')}</span>
          <span className={styles.year}>{book.yearText}</span>
        </div>
        <h3 className={styles.title}>{book.title}</h3>
        <p className={styles.desc}>{book.description}</p>
        <div className={styles.meta}>
          <span>{book.chapterCount} 章</span>
          <span className={styles.sep} aria-hidden="true" />
          <span>{formatWords(book.wordCount)}</span>
        </div>
        {progress === null ? (
          <div className={styles.progress}>
            <span className={styles.unread}>未开始</span>
          </div>
        ) : (
          <div className={styles.progress}>
            <span className={styles.track}>
              <span className={styles.fill} style={{ width: `${Math.max(1.5, progress * 100)}%` }} />
            </span>
            <span className={styles.pct}>已读 {formatPercent(progress)}</span>
          </div>
        )}
      </div>
    </Link>
  );
}
