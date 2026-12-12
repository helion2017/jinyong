import { useEffect } from 'react';

const SITE_TITLE = '听雨书斋 · 金庸与鲁迅作品阅读';

export function useDocumentTitle(title: string | undefined): void {
  useEffect(() => {
    document.title = title ? `${title} · 听雨书斋` : SITE_TITLE;
    return () => {
      document.title = SITE_TITLE;
    };
  }, [title]);
}
