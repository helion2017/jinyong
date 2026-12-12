import styles from './SiteFooter.module.css';

export function SiteFooter() {
  return (
    <footer className={`${styles.footer} print-hide`}>
      <div className={`container ${styles.inner}`}>
        <p className={styles.copy}>听雨书斋 · 金庸与鲁迅作品阅读</p>
        <p className={styles.note}>正文版权归原作者及出版方所有，本站仅供本地个人阅读，请勿传播。</p>
      </div>
    </footer>
  );
}
