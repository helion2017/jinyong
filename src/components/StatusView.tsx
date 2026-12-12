import type { ReactNode } from 'react';
import styles from './StatusView.module.css';

export function LoadingView({ label = '正在载入…' }: { label?: string }) {
  return (
    <div className={styles.center} role="status" aria-live="polite">
      <span className={styles.spinner} aria-hidden="true" />
      <p className={styles.label}>{label}</p>
    </div>
  );
}

interface ErrorViewProps {
  message: string;
  onRetry?: () => void;
  children?: ReactNode;
}

export function ErrorView({ message, onRetry, children }: ErrorViewProps) {
  return (
    <div className={styles.center} role="alert">
      <p className={styles.kicker}>未能打开</p>
      <h1 className={styles.message}>{message}</h1>
      <div className={styles.actions}>
        {onRetry && (
          <button type="button" className="btn" onClick={onRetry}>
            重试
          </button>
        )}
        {children}
      </div>
    </div>
  );
}
