import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useParams } from 'react-router-dom';
import { LoaderCircle, Pause, Play } from 'lucide-react';
import { api } from '@/api';
import { useBookDataContext } from '@/pages/Book/BookDataContext';
import type { ChapterEditorHandle } from '@/pages/Book/components/ChapterTextPanel';
import { useLinePreview } from '../useLinePreview';
import { isPlayLineKey, lineIdsInRange, lineRangesInText } from '../lineAudio';
import type { ScriptSpan } from '@/types';
import { paintsSaving } from '@/utils/paintsLeftSaving';

interface Paragraph {
  number: number;
  start: number;
  end: number;
}

interface Measured extends Paragraph {
  top: number;
  bottom: number;
  /** Middle of the first row of text. */
  centre: number;
}

/** The paragraphs of the text box: its lines that hold words. */
function paragraphsOf(text: string): Paragraph[] {
  const found: Paragraph[] = [];
  let start = 0;
  for (const line of text.split('\n')) {
    if (line.trim()) found.push({ number: found.length + 1, start, end: start + line.length });
    start += line.length + 1;
  }
  return found;
}

const paragraphAt = (paragraphs: Paragraph[], index: number) =>
  paragraphs.find((paragraph) => index >= paragraph.start && index <= paragraph.end) ?? null;

const MIRRORED = [
  'box-sizing', 'width', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
  'border-top-width', 'border-right-width', 'border-bottom-width', 'border-left-width',
  'font-family', 'font-size', 'font-weight', 'font-style', 'letter-spacing', 'word-spacing',
  'line-height', 'text-indent', 'text-transform', 'tab-size',
];

// A textarea cannot say where its text sits, so lay it out again in a hidden
// copy with the same type and width.
function measure(textarea: HTMLTextAreaElement): Measured[] {
  const mirror = document.createElement('div');
  const style = window.getComputedStyle(textarea);
  for (const property of MIRRORED) mirror.style.setProperty(property, style.getPropertyValue(property));
  Object.assign(mirror.style, { position: 'absolute', visibility: 'hidden', whiteSpace: 'pre-wrap', overflowWrap: 'break-word' });
  const paragraphs = paragraphsOf(textarea.value);
  let at = 0;
  const marks = paragraphs.map((paragraph) => {
    mirror.append(textarea.value.slice(at, paragraph.start));
    const mark = document.createElement('span');
    mark.textContent = textarea.value.slice(paragraph.start, paragraph.end);
    mirror.append(mark);
    at = paragraph.end;
    return mark;
  });
  document.body.appendChild(mirror);
  const measured = paragraphs.map((paragraph, index) => {
    const mark = marks[index];
    const row = mark.getClientRects()[0]?.height ?? 0;
    return { ...paragraph, top: mark.offsetTop, bottom: mark.offsetTop + mark.offsetHeight, centre: mark.offsetTop + row / 2 };
  });
  mirror.remove();
  return measured;
}

/**
 * The paragraphs that play for one paragraph. A stored line can hold several,
 * and playing it plays them all.
 */
function playedFor(text: string, spans: ScriptSpan[], paragraphs: Paragraph[], target: Paragraph) {
  const lines = lineRangesInText(text, spans).filter((line) => line.start < target.end && line.end > target.start);
  const from = paragraphs.find((item) => item.end > Math.min(target.start, ...lines.map((line) => line.start)));
  const to = [...paragraphs].reverse().find((item) => item.start < Math.max(target.end, ...lines.map((line) => line.end)));
  return { from: from?.number ?? target.number, to: to?.number ?? target.number };
}

/** Write's Play buttons: beside the paragraph with the caret, and the one under the mouse. */
export function WriteLinePlay({ textareaRef, noticeSlot, text, savedText, save }: ChapterEditorHandle) {
  const { bookId } = useBookDataContext();
  // The workspace mounts each mode per chapter, from the route.
  const { chapterId = '' } = useParams<{ chapterId?: string }>();
  const reload = useCallback(async () => {
    const painting = paintsSaving(chapterId);
    if (painting) await painting;
    return api.fetchScriptView(chapterId);
  }, [chapterId]);
  const preview = useLinePreview({ bookId, chapterId, reload });
  const [spans, setSpans] = useState<ScriptSpan[]>([]);
  const [caret, setCaret] = useState<number | null>(null);
  const [hovered, setHovered] = useState<number | null>(null);
  const [tops, setTops] = useState<Record<number, number>>({});
  const [played, setPlayed] = useState<{ from: number; to: number; ids: string[] } | null>(null);
  const [saving, setSaving] = useState<number | null>(null);
  const measuredRef = useRef<{ text: string; width: number; list: Measured[] } | null>(null);

  const paragraphs = useMemo(() => paragraphsOf(text), [text]);
  const caretParagraph = caret === null ? null : paragraphAt(paragraphs, caret);
  const hoveredParagraph = paragraphs.find((item) => item.number === hovered) ?? null;

  // The stored lines, to name what a press will play.
  useEffect(() => {
    let live = true;
    void Promise.resolve(reload()).then((script) => { if (live && script) setSpans(script.spans); })
      .catch((error) => console.error('Failed to load the chapter lines', error));
    return () => { live = false; };
  }, [reload, savedText]);

  const measured = useCallback((textarea: HTMLTextAreaElement) => {
    const cache = measuredRef.current;
    if (cache && cache.text === textarea.value && cache.width === textarea.clientWidth) return cache.list;
    const list = measure(textarea);
    measuredRef.current = { text: textarea.value, width: textarea.clientWidth, list };
    return list;
  }, []);

  const place = useCallback(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    const next: Record<number, number> = {};
    for (const item of measured(textarea)) {
      // Stays beside the text box when its paragraph has scrolled out of sight.
      const centre = Math.min(Math.max(0, item.centre - textarea.scrollTop), textarea.clientHeight);
      next[item.number] = textarea.offsetTop + centre - 22;
    }
    setTops(next);
  }, [textareaRef, measured, text]);

  useEffect(() => { place(); }, [place, caretParagraph?.number, hovered]);

  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    const follow = () => {
      if (document.activeElement === textarea) setCaret(textarea.selectionStart);
    };
    const events = ['focus', 'click', 'keyup', 'input', 'select'];
    events.forEach((name) => textarea.addEventListener(name, follow));
    document.addEventListener('selectionchange', follow);
    textarea.addEventListener('scroll', place);
    // The box and the gutter beside it, where the buttons are.
    const area = textarea.parentElement ?? textarea;
    const point = (event: MouseEvent) => {
      if ((event.target as HTMLElement).closest('button')) return;
      const y = event.clientY - textarea.getBoundingClientRect().top + textarea.scrollTop;
      setHovered(measured(textarea).find((item) => y >= item.top && y <= item.bottom)?.number ?? null);
    };
    const leave = () => setHovered(null);
    area.addEventListener('mousemove', point);
    area.addEventListener('mouseleave', leave);
    // Wrapping changes with the width.
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place);
    observer?.observe(textarea);
    follow();
    return () => {
      events.forEach((name) => textarea.removeEventListener(name, follow));
      document.removeEventListener('selectionchange', follow);
      textarea.removeEventListener('scroll', place);
      area.removeEventListener('mousemove', point);
      area.removeEventListener('mouseleave', leave);
      observer?.disconnect();
    };
  }, [textareaRef, place, measured]);

  const playedState = played ? preview.stateOf(played.ids[0]) : 'idle';
  const isPlayed = (number: number) => !!played && number >= played.from && number <= played.to;

  const playParagraph = async (start?: number) => {
    const textarea = textareaRef.current;
    if (!textarea || saving !== null) return;
    const value = textarea.value;
    const target = paragraphAt(paragraphsOf(value), start ?? textarea.selectionStart);
    if (!target) return;
    if (isPlayed(target.number) && (playedState === 'rendering' || playedState === 'playing')) {
      preview.stop();
      return;
    }
    preview.stop();
    setSaving(target.number);
    try {
      if (!(await save())) return;
      const script = await reload();
      setSpans(script.spans);
      const ids = lineIdsInRange(value, script.spans, target.start, target.end);
      if (ids.length === 0) return;
      setPlayed({ ...playedFor(value, script.spans, paragraphsOf(value), target), ids });
      void preview.play(ids);
    } catch (error) {
      console.error('Failed to play the paragraph', error);
    } finally {
      setSaving(null);
    }
  };

  const playRef = useRef(playParagraph);
  playRef.current = playParagraph;
  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isPlayLineKey(event)) return;
      event.preventDefault();
      if (event.repeat) return;
      void playRef.current();
    };
    textarea.addEventListener('keydown', onKeyDown);
    return () => textarea.removeEventListener('keydown', onKeyDown);
  }, [textareaRef]);

  const rangeOf = (paragraph: Paragraph) =>
    (isPlayed(paragraph.number) && playedState !== 'idle' ? played! : playedFor(text, spans, paragraphs, paragraph));

  const shown = caretParagraph ? [caretParagraph] : [];
  if (hoveredParagraph && (!caretParagraph || rangeOf(hoveredParagraph).from !== rangeOf(caretParagraph).from)) {
    shown.push(hoveredParagraph);
  }
  const activeState = played && shown.some((item) => isPlayed(item.number)) ? playedState : 'idle';

  return (
    <>
      {shown.map((paragraph) => {
        const { from, to } = rangeOf(paragraph);
        const state = isPlayed(paragraph.number) ? playedState : 'idle';
        const busy = saving === paragraph.number || state === 'rendering';
        const verb = busy ? 'Rendering' : state === 'playing' ? 'Pause' : 'Play';
        const name = `${verb} ${from === to ? `paragraph ${from}` : `paragraphs ${from} to ${to}`}`;
        return (
          <button
            key={paragraph.number}
            type="button"
            className="line-play line-play--active write-line-play"
            style={{ top: tops[paragraph.number] ?? 0 }}
            aria-label={name}
            title={name}
            aria-keyshortcuts={paragraph === caretParagraph ? 'Alt+Space' : undefined}
            // Keeps the caret, and so the paragraph, where it is.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => void playParagraph(paragraph.start)}
          >
            {busy ? <LoaderCircle size={16} aria-hidden="true" className="animate-spin" />
              : state === 'playing'
                ? <Pause size={16} fill="currentColor" aria-hidden="true" />
                : <Play size={16} fill="currentColor" aria-hidden="true" />}
          </button>
        );
      })}
      <span className="sr-only" role="status">
        {activeState === 'rendering' ? 'Rendering this paragraph…' : activeState === 'playing' ? 'Playing' : ''}
      </span>
      {noticeSlot && preview.errorMessage && createPortal(
        <p className="write-line-play__error" role="alert">{preview.errorMessage}</p>,
        noticeSlot,
      )}
    </>
  );
}
