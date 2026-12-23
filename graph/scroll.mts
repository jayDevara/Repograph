export const visibleRowCount = 8;
export const rowHeight = 24;
export const overflowHeight = 20;

export function fileListWindow(fileCount: number, scrollTop: number) {
  const height = Math.min(fileCount, visibleRowCount) * rowHeight;
  const maximum = Math.max(0, fileCount * rowHeight - height);
  const offset = Math.min(maximum, Math.max(0, Number.isFinite(scrollTop) ? scrollTop : 0));
  const first = Math.floor(offset / rowHeight);
  const end = Math.min(fileCount, Math.ceil((offset + height) / rowHeight));
  return { height, offset, first, end, above: first, below: fileCount - end, summaryHeight: maximum > 0 ? overflowHeight : 0 };
}

/** Off-screen endpoints collect on labelled boundaries, never another file's row. */
export function rowPortTop(index: number, fileCount: number, scrollTop: number, headerHeight: number): number {
  const window = fileListWindow(fileCount, scrollTop);
  const start = index * rowHeight;
  if (index < window.first) return 1 + headerHeight + window.summaryHeight / 2;
  if (index >= window.end) return 1 + headerHeight + window.summaryHeight + window.height + window.summaryHeight / 2;
  const visibleStart = Math.max(0, start - window.offset);
  const visibleEnd = Math.min(window.height, start + rowHeight - window.offset);
  return 1 + headerHeight + window.summaryHeight + (visibleStart + visibleEnd) / 2;
}
