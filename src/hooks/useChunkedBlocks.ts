import { useEffect, useRef, useState } from 'react';
import { scheduleIdle } from '../lib/idle';

/**
 * 长章分块渲染：先渲染首屏若干段，其余段落利用空闲时间追加。
 * 追加只发生在文末，不会改变已有内容的布局，因此不会造成阅读位置跳动。
 */
export function useChunkedBlocks(
  key: string,
  total: number,
  initial = 60,
  chunk = 80,
  /** 至少先渲染到该段落序号之后，用于搜索 / 书签定位 */
  ensure = 0,
): { visible: number; done: boolean } {
  const [state, setState] = useState({ key, count: Math.min(initial, total) });
  const floorRef = useRef({ key, count: Math.min(Math.max(initial, ensure), total) });

  useEffect(() => {
    setState({ key, count: Math.min(initial, total) });
  }, [key, initial, total]);

  const floor = Math.min(total, Math.max(initial, ensure));
  if (floorRef.current.key !== key) {
    floorRef.current = { key, count: floor };
  } else if (floor > floorRef.current.count) {
    floorRef.current.count = floor;
  }

  // 只增不减：搜索定位移除后已渲染的段落不会被卸载
  const visible =
    state.key === key
      ? Math.min(total, Math.max(state.count, floorRef.current.count))
      : floorRef.current.count;

  useEffect(() => {
    if (visible >= total) return;
    let cancelled = false;
    const cancel = scheduleIdle(() => {
      if (cancelled) return;
      setState((prev) =>
        prev.key === key
          ? { key, count: Math.min(total, prev.count + chunk) }
          : { key, count: Math.min(total, initial + chunk) },
      );
    }, 240);
    return () => {
      cancelled = true;
      cancel();
    };
  }, [key, visible, total, chunk, initial]);

  return { visible, done: visible >= total };
}
