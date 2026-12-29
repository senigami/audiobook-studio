import type { ScriptSpan, ScriptViewResponse } from '@/types';

/** One audio file and the lines heard in it, in reading order. */
export interface LineAudioFile {
  ids: string[];
  url: string;
}

/**
 * Which file each spoken line is heard in. Lines rendered together share one
 * file, so a line's place inside it comes from its share of the text
 * (lineShare).
 */
export function lineAudioFiles(
  script: ScriptViewResponse,
  spokenLines: ScriptSpan[],
  bookId: string,
  chapterId: string,
): LineAudioFile[] {
  const files: LineAudioFile[] = [];
  for (const span of spokenLines) {
    const group = script.audio_groups.find((item) => item.span_ids.includes(span.id));
    const path = span.audio_file_path || group?.audio_file_path || group?.asset_url?.split('/').pop();
    if (!path) continue;
    const url = `/api/projects/${bookId}/chapters/${chapterId}/assets/segment?filename=${encodeURIComponent(path)}`;
    const existing = files.find((file) => file.url === url);
    if (existing) existing.ids.push(span.id);
    else files.push({ ids: [span.id], url });
  }
  return files;
}

const linesIn = (file: LineAudioFile, spokenLines: ScriptSpan[]) =>
  file.ids.map((id) => spokenLines.find((span) => span.id === id)!);

const lengthOf = (lines: ScriptSpan[]) => lines.reduce((sum, span) => sum + span.text.length, 0);

/** Where a line starts and ends inside its file, as fractions of the file. */
export function lineShare(file: LineAudioFile, spokenLines: ScriptSpan[], spanId: string): { start: number; end: number } {
  const lines = linesIn(file, spokenLines);
  const total = lengthOf(lines);
  if (!total) return { start: 0, end: 1 };
  const index = file.ids.indexOf(spanId);
  const before = lengthOf(lines.slice(0, index));
  return { start: before / total, end: (before + lines[index].text.length) / total };
}

/** The line heard at this fraction of the file. */
export function lineAtFraction(file: LineAudioFile, spokenLines: ScriptSpan[], fraction: number): string | null {
  const lines = linesIn(file, spokenLines);
  const position = fraction * lengthOf(lines);
  let offset = 0;
  return lines.find((span) => { offset += span.text.length; return position < offset; })?.id ?? lines[lines.length - 1]?.id ?? null;
}

/**
 * Where each line sits in the chapter's plain text. Whitespace is ignored when
 * matching, because splitting into lines does not keep it exactly. A line not
 * found as written (unsaved text) is left out.
 */
export function lineRangesInText(text: string, spans: ScriptSpan[]): { id: string; start: number; end: number }[] {
  let squeezed = '';
  const origin: number[] = [];
  for (let index = 0; index < text.length; index += 1) {
    if (/\s/.test(text[index])) continue;
    squeezed += text[index];
    origin.push(index);
  }
  const ranges: { id: string; start: number; end: number }[] = [];
  let cursor = 0;
  for (const span of spans) {
    const needle = span.text.replace(/\s+/g, '');
    if (!needle) continue;
    const found = squeezed.indexOf(needle, cursor);
    if (found < 0) continue;
    cursor = found + needle.length;
    ranges.push({ id: span.id, start: origin[found], end: origin[cursor - 1] + 1 });
  }
  return ranges;
}

/** The lines whose text overlaps this part of the chapter's plain text. */
export function lineIdsInRange(text: string, spans: ScriptSpan[], start: number, end: number): string[] {
  return lineRangesInText(text, spans).filter((line) => line.start < end && line.end > start).map((line) => line.id);
}

/** Option+Space on a Mac types a non-breaking space, so match the physical key. */
export function isPlayLineKey(event: { altKey: boolean; code: string }): boolean {
  return event.altKey && event.code === 'Space';
}
