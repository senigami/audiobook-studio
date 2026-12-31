/**
 * The server slices Python strings, which count Unicode code points; a JS
 * index counts UTF-16 units, so every astral character (emoji, CJK extension
 * ideographs) before `index` would shift an offset sent as-is by one.
 * Convert any text offset to code points before it goes over the wire.
 */
export function toCodePointOffset(text: string, index: number): number {
  return Array.from(text.slice(0, index)).length;
}
