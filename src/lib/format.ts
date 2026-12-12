export function formatWords(words: number): string {
  if (words >= 10000) {
    const value = words / 10000;
    return `${value >= 100 ? Math.round(value) : value.toFixed(1)} 万字`;
  }
  return `${words.toLocaleString('zh-CN')} 字`;
}

export function formatCount(value: number): string {
  return value.toLocaleString('zh-CN');
}

export function formatPercent(ratio: number, digits = 0): string {
  return `${(Math.min(1, Math.max(0, ratio)) * 100).toFixed(digits)}%`;
}

export function kindLabel(kind: string): string | null {
  if (kind === 'preface') return '序';
  if (kind === 'appendix') return '附录';
  return null;
}
