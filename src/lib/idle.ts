interface IdleDeadline {
  didTimeout: boolean;
  timeRemaining: () => number;
}

type IdleWindow = Window & {
  requestIdleCallback?: (callback: (deadline: IdleDeadline) => void, options?: { timeout: number }) => number;
  cancelIdleCallback?: (handle: number) => void;
};

/** 在浏览器空闲时执行；不支持 requestIdleCallback 时退化为 setTimeout */
export function scheduleIdle(callback: () => void, timeout = 400): () => void {
  const view = window as IdleWindow;
  if (typeof view.requestIdleCallback === 'function') {
    const handle = view.requestIdleCallback(() => callback(), { timeout });
    return () => view.cancelIdleCallback?.(handle);
  }
  const handle = window.setTimeout(callback, 1);
  return () => window.clearTimeout(handle);
}
