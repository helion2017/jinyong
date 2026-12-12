import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useAuthStore } from '../store/auth';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import styles from './LockScreen.module.css';

/** 首屏口令界面：解锁前不发起任何正文/索引请求 */
export function LockScreen() {
  useDocumentTitle('需要访问口令');
  const status = useAuthStore((state) => state.status);
  const error = useAuthStore((state) => state.error);
  const remember = useAuthStore((state) => state.remember);
  const setRemember = useAuthStore((state) => state.setRemember);
  const unlock = useAuthStore((state) => state.unlock);

  const [password, setPassword] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const busy = status === 'unlocking';
  const restoring = status === 'restoring';

  useEffect(() => {
    if (status === 'locked') inputRef.current?.focus();
  }, [status]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy || restoring) return;
    const ok = await unlock(password);
    if (!ok) {
      setPassword('');
      inputRef.current?.focus();
    }
  };

  return (
    <div className={styles.page}>
      <section className={styles.card} aria-labelledby="lock-title">
        <p className={styles.kicker}>听雨书斋</p>
        <h1 className={styles.title} id="lock-title">
          请输入访问口令
        </h1>
        <p className={styles.hint}>
          本站正文与搜索索引均以密文存放，口令只在本机浏览器内用于解密，不会发送到服务器。
        </p>

        <form className={styles.form} onSubmit={handleSubmit}>
          <label className={styles.label} htmlFor="lock-password">
            访问口令
          </label>
          <input
            ref={inputRef}
            id="lock-password"
            className={styles.input}
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="请输入站长提供的口令"
            autoComplete="current-password"
            enterKeyHint="go"
            disabled={busy || restoring}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? 'lock-error' : undefined}
          />
          <label className={styles.remember}>
            <input
              type="checkbox"
              checked={remember}
              onChange={(event) => setRemember(event.target.checked)}
              disabled={busy || restoring}
            />
            <span>本次会话内保持解锁（关闭浏览器后失效）</span>
          </label>

          {error && (
            <p className={styles.error} id="lock-error" role="alert">
              {error}
            </p>
          )}

          <button className={`btn btn-primary ${styles.submit}`} type="submit" disabled={busy || restoring}>
            {busy ? '正在解密…' : restoring ? '正在校验会话…' : '进入书斋'}
          </button>
        </form>

        <p className={styles.footnote}>忘记口令请向站长索取；口令更换后需要重新输入。</p>
      </section>
    </div>
  );
}
