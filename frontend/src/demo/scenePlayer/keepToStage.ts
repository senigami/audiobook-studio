/**
 * A scene drives the real app inside a frame, and must not touch the page that
 * shows it. An inert frame does not stop this: its own focus() and select()
 * still take the keyboard from the reader and scroll them to the frame.
 *
 * The browser's scrollIntoView also scrolls every page framing this one, so a
 * scene shown in Help would drag the reader to itself. Inside a stage it moves
 * only the stage's own scrollers.
 */
type Position = ScrollLogicalPosition | undefined;

/** How far to scroll so the span start..end sits in the view from..to. */
const distance = (start: number, end: number, from: number, to: number, position: Position) => {
  if (position === 'center') return (start + end - from - to) / 2;
  if (position === 'end') return end - to;
  if (position !== 'nearest') return start - from;
  // Already covering the view, or inside it: nothing to do.
  if ((start <= from && end >= to) || (start >= from && end <= to)) return 0;
  return (start < from) === (end - start < to - from) ? start - from : end - to;
};

function scrollWithinStage(this: Element, options?: boolean | ScrollIntoViewOptions) {
  const { block = options === false ? 'end' : 'start', inline = 'nearest' } = typeof options === 'object' ? options : {};
  const page = document.scrollingElement;
  for (let box = this.parentElement; box; box = box.parentElement) {
    const root = box === page;
    const style = getComputedStyle(box);
    if (!root && [style.overflowX, style.overflowY].every(value => value === 'visible' || value === 'clip')) continue;
    const target = this.getBoundingClientRect();
    const view = root ? { left: 0, top: 0 } : box.getBoundingClientRect();
    const left = view.left + (root ? 0 : box.clientLeft);
    const top = view.top + (root ? 0 : box.clientTop);
    box.scrollTop += distance(target.top, target.bottom, top, top + box.clientHeight, block);
    box.scrollLeft += distance(target.left, target.right, left, left + box.clientWidth, inline);
  }
}

const ignore = () => undefined;

export const keepToStage = () => {
  Element.prototype.scrollIntoView = scrollWithinStage;
  HTMLElement.prototype.focus = ignore;
  SVGElement.prototype.focus = ignore;
  HTMLInputElement.prototype.select = ignore;
  HTMLTextAreaElement.prototype.select = ignore;
  // The reader may be listening to their own book.
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function playMuted(this: HTMLMediaElement) {
    this.muted = true;
    return play.call(this);
  };
};
