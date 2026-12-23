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
