import type { BookSummary } from '../types';
import styles from './BookCover.module.css';

interface BookCoverProps {
  book: Pick<BookSummary, 'id' | 'title' | 'seriesOrder'>;
  authorName?: string;
  size?: 'sm' | 'md' | 'lg';
}

/** FNV-1a：由书籍 id 得到稳定的图形种子，保证同一本书封面永远一致 */
function seedOf(input: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** 用三条正弦山脊拼出「水墨远山」，参数全部来自种子，纯 SVG、无外部图片 */
function buildRidges(seed: number): string[] {
  return [0, 1, 2].map((layer) => {
    const base = 100 + layer * 21;
    const amplitude = 5 + ((seed >>> (layer * 4)) & 7);
    const phase = (((seed >>> (layer * 3 + 2)) & 15) / 15) * Math.PI;
    const turns = 1 + ((seed >>> (layer + 5)) & 1);
    const points: string[] = [];
    for (let step = 0; step <= 12; step += 1) {
      const x = (step / 12) * 120;
      const y = base - Math.sin((step / 12) * Math.PI * turns + phase) * amplitude;
      points.push(`${step === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`);
    }
    return `${points.join(' ')} L120 168 L0 168 Z`;
  });
}

export function BookCover({ book, authorName = '', size = 'md' }: BookCoverProps) {
  const seed = seedOf(`${book.id}:${book.title}`);
  const ridges = buildRidges(seed);
  const moon = {
    x: 26 + (seed % 52),
    y: 24 + ((seed >>> 7) % 18),
    r: 8 + ((seed >>> 11) % 4),
  };
  const sealChar = [...(authorName || book.title)][0] ?? '书';

  return (
    <span className={`${styles.cover} ${styles[size]}`} aria-hidden="true">
      <svg className={styles.art} viewBox="0 0 120 168" preserveAspectRatio="xMidYMid slice">
        <circle cx={moon.x} cy={moon.y} r={moon.r} className={styles.moon} />
        <path d={ridges[0]} className={styles.ridgeFar} />
        <path d={ridges[1]} className={styles.ridgeMid} />
        <path d={ridges[2]} className={styles.ridgeNear} />
      </svg>
      <span className={styles.frame} />
      <span className={styles.spine} />
      <span className={styles.title}>{book.title}</span>
      <span className={styles.foot}>
        <span className={styles.order}>{String(book.seriesOrder).padStart(2, '0')}</span>
        <span className={styles.seal}>{sealChar}</span>
      </span>
    </span>
  );
}
