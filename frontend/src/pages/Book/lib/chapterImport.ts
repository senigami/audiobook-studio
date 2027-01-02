/** Manuscript types chapter import accepts; the server parses each (app/utils/text/manuscript_import.py). */
const SUPPORTED_IMPORT_EXTENSIONS = ['docx', 'txt', 'md'];

/** The file-picker `accept` value for manuscript imports. */
export const CHAPTER_IMPORT_ACCEPT = '.docx,.txt,.md';
/** How the supported types read in copy. */
export const CHAPTER_IMPORT_TYPES_LABEL = '.docx, .txt or .md';

export function getChapterImportFileExtension(file: File): string {
  const parts = file.name.toLowerCase().split('.');
  return parts.length > 1 ? parts.pop() || '' : '';
}

export function isSupportedChapterImportFile(file: File): boolean {
  return SUPPORTED_IMPORT_EXTENSIONS.includes(getChapterImportFileExtension(file));
}

/** Plain-text files the browser can count words in itself; other types need the server to read them. */
export function isPlainTextChapterImportFile(file: File): boolean {
  return getChapterImportFileExtension(file) === 'txt';
}

export function getChapterImportFileTitle(file: File): string {
  return file.name.replace(/\.[^/.]+$/, '') || 'Imported chapter';
}

export function getChapterImportError(file: File): string {
  return `Studio can't import ${file.name}. Use ${CHAPTER_IMPORT_TYPES_LABEL}.`;
}

/** The Add Chapter sheet also takes an EPUB, which it splits into chapter rows before import. */
export const CHAPTER_SHEET_IMPORT_ACCEPT = `${CHAPTER_IMPORT_ACCEPT},.epub`;
export const CHAPTER_SHEET_TYPES_LABEL = '.docx, .txt, .md or .epub';

export function isEpubFile(file: File): boolean {
  return getChapterImportFileExtension(file) === 'epub';
}

/**
 * One chapter read from an EPUB, as a text file the ordinary chapter import takes.
 * The file is named for the chapter title, which import uses as the chapter's title.
 * `order` keeps two chapters with the same title and length apart.
 */
export function epubChapterFile(title: string, text: string, order: number): File {
  const name = title.replace(/[\\/]/g, '-').trim() || `Chapter ${order + 1}`;
  return new File([text], `${name}.txt`, { type: 'text/plain', lastModified: order });
}
