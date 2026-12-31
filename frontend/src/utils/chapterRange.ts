/** "Ch 5 only", "Ch 1 to 9", "Ch 2, 4, 7", or the first four and a count. */
export function formatChapterRange(chapters: number[] | undefined): string {
  if (!chapters || chapters.length === 0) return '';
  if (chapters.length === 1) return `Ch ${chapters[0]} only`;
  const contiguous = chapters.every((n, i) => i === 0 || n === chapters[i - 1] + 1);
  if (contiguous) return `Ch ${chapters[0]} to ${chapters[chapters.length - 1]}`;
  if (chapters.length <= 4) return `Ch ${chapters.join(', ')}`;
  return `Ch ${chapters.slice(0, 4).join(', ')} and ${chapters.length - 4} more`;
}
