import { useCallback, useEffect, useState } from 'react';

export interface AsyncResult<T> {
  data: T | null;
  error: Error | null;
  loading: boolean;
  retry: () => void;
}

/** 极简数据请求 hook：依赖变化时重新请求，并丢弃过期结果 */
export function useAsync<T>(factory: () => Promise<T>, deps: readonly unknown[]): AsyncResult<T> {
  const [state, setState] = useState<{ data: T | null; error: Error | null; loading: boolean }>({
    data: null,
    error: null,
    loading: true,
  });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    setState({ data: null, error: null, loading: true });
    factory().then(
      (data) => {
        if (alive) setState({ data, error: null, loading: false });
      },
      (error: unknown) => {
        if (alive) {
          setState({
            data: null,
            error: error instanceof Error ? error : new Error(String(error)),
            loading: false,
          });
        }
      },
    );
    return () => {
      alive = false;
    };
    // factory 由调用方按 deps 约定保持稳定
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, attempt]);

  const retry = useCallback(() => setAttempt((value) => value + 1), []);

  return { ...state, retry };
}
