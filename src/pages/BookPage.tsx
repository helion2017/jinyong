import { Link, useParams } from 'react-router-dom';
import { useEffect } from 'react';
import { getBookMeta } from '../api/data';
import { useAsync } from '../hooks/useAsync';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { scheduleIdle } from '../lib/idle';
import { useProgressStore } from '../store/progress';
import { bookProgress, resumeChapter } from '../lib/progress';
import { formatCount, formatPercent, formatWords } from '../lib/format';
import { ChapterList } from '../components/ChapterList';
import { BookCover } from '../components/BookCover';
import { ErrorView, LoadingView } from '../components/StatusView';
import { Icon } from '../components/Icon';
import styles from './BookPage.module.css';

export default function BookPage() {
  const { bookId = '' } = useParams();
  const { data: book, error, loading, retry } = useAsync(() => getBookMeta(bookId), [bookId]);
  const positions = useProgressStore((state) => state.positions);
  useDocumentTitle(book?.title);

  // 用户停在作品页时多半马上要读，空闲时把阅读器代码提前取回来
  useEffect(() => {
    const cancel = scheduleIdle(() => {
      void import('./ReaderPage');
    }, 2000);
    return cancel;
  }, []);

  const position = positions[bookId];
  const progress = book ? bookProgress(book, position) : null;
  const target = book ? resumeChapter(book, position) : undefined;
  const finished = progress !== null && progress >= 0.999;

  if (loading) return <LoadingView label="正在取书…" />;
  if (error || !book) {
    return (
      <ErrorView message={error?.message ?? '作品不存在'} onRetry={retry}>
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
        <Link to={`/author/${book.authorId}`}>{book.authorName}</Link>
        <Icon name="chevron-right" size={13} />
        <span aria-current="page">{book.title}</span>
      </nav>

      <section className={styles.hero}>
        <div className={styles.heroMain}>
          <p className={styles.eyebrow}>
            {book.authorName} · {book.yearText}
          </p>
          <h1 className={styles.title}>{book.title}</h1>
          <p className={styles.desc}>{book.description}</p>
          <div className={styles.facts}>
            <span className="chip">{formatCount(book.chapterCount)} 章</span>
            <span className="chip">{formatWords(book.wordCount)}</span>
            {book.authorId === 'jinyong' && <span className="chip">世纪新修版</span>}
          </div>
          <div className={styles.actions}>
            {target && (
              <Link className="btn btn-primary" to={`/read/${book.id}/${target.id}`}>
                {finished ? '重新阅读' : progress === null ? '开始阅读' : '继续阅读'}
                <Icon name="arrow-right" size={16} />
              </Link>
            )}
            <Link className="btn" to={`/author/${book.authorId}`}>
              作者页
            </Link>
          </div>
          {position && progress !== null && (
            <p className={styles.lastRead}>
              上次读到
              <Link to={`/read/${book.id}/${position.chapterId}`} className={styles.lastChapter}>
                {book.chapters.find((chapter) => chapter.id === position.chapterId)?.title ?? '未知章节'}
              </Link>
              <span className={styles.lastPercent}>全书 {formatPercent(progress, 1)}</span>
            </p>
          )}
        </div>

        <div className={styles.coverSlot}>
          <BookCover book={book} authorName={book.authorName} size="lg" />
        </div>
      </section>

      <section className={styles.panel} id="chapters">
        <header className={styles.panelHead}>
          <div>
            <p className={styles.panelKicker}>目录</p>
            <h2>共 {formatCount(book.chapterCount)} 章</h2>
          </div>
          <span className={styles.panelMeta}>{formatWords(book.wordCount)}</span>
        </header>
        <ChapterList book={book} currentChapterId={position?.chapterId} variant="page" />
      </section>
    </div>
  );
}
