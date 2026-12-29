import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { LoaderCircle, Pause, Play } from 'lucide-react';
import { api } from '@/api';
import { useBookDataContext } from '@/pages/Book/BookDataContext';
import type { ChapterEditorHandle } from '@/pages/Book/components/ChapterTextPanel';
import { useLinePreview } from '../useLinePreview';
import { isPlayLineKey, lineIdsInRange } from '../lineAudio';

interface Paragraph {
  number: number;
  start: number;
  end: number;
}

/** The paragraph (one line of the text box) holding the caret; null when it is blank. */
function paragraphAt(text: string, caret: number): Paragraph | null {
  const start = text.lastIndexOf('\n', caret - 1) + 1;
  const newline = text.indexOf('\n', caret);
  const end = newline < 0 ? text.length : newline;
  if (!text.slice(start, end).trim()) return null;
  const number = text.slice(0, start).split('\n').filter((line) => line.trim()).length + 1;
  return { number, start, end };
}

const MIRRORED = [
  'box-sizing', 'width', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
  'border-top-width', 'border-right-width', 'border-bottom-width', 'border-left-width',
  'font-family', 'font-size', 'font-weight', 'font-style', 'letter-spacing', 'word-spacing',
  'line-height', 'text-indent', 'text-transform', 'tab-size',
];

// A textarea cannot say where a character sits, so lay the text out again in
// a hidden copy with the same type and width.
function lineCentreInTextarea(textarea: HTMLTextAreaElement, index: number): number {
  const mirror = document.createElement('div');
  const style = window.getComputedStyle(textarea);
  for (const property of MIRRORED) mirror.style.setProperty(property, style.getPropertyValue(property));
  Object.assign(mirror.style, { position: 'absolute', visibility: 'hidden', whiteSpace: 'pre-wrap', overflowWrap: 'break-word' });
  mirror.textContent = textarea.value.slice(0, index);
  const marker = document.createElement('span');
  marker.textContent = textarea.value.slice(index) || '.';
  mirror.appendChild(marker);
  document.body.appendChild(mirror);
  const centre = marker.offsetTop + (marker.getClientRects()[0]?.height ?? 0) / 2;
  mirror.remove();
  return centre;
}

/** Write's one Play button, beside the paragraph the caret is in. */
export function WriteLinePlay({ textareaRef, text, save }: ChapterEditorHandle) {
  const { bookId } = useBookDataContext();
  // The workspace mounts each mode per chapter, from the route.
  const { chapterId = '' } = useParams<{ chapterId?: string }>();
  const reload = useCallback(() => api.fetchScriptView(chapterId), [chapterId]);
  const preview = useLinePreview({ bookId, chapterId, reload });
  const [caret, setCaret] = useState<number | null>(null);
  const [top, setTop] = useState(0);
  const [played, setPlayed] = useState<{ number: number; ids: string[] } | null>(null);
  const [saving, setSaving] = useState(false);

  const paragraph = caret === null ? null : paragraphAt(text, caret);

  const place = useCallback(() => {
    const textarea = textareaRef.current;
    if (!textarea || !paragraph) return;
    const centre = lineCentreInTextarea(textarea, paragraph.start) - textarea.scrollTop;
    // Stays beside the text box when its paragraph has scrolled out of sight.
    setTop(textarea.offsetTop + Math.min(Math.max(0, centre), textarea.clientHeight) - 22);
  }, [textareaRef, paragraph?.start, text]);

  useEffect(() => { place(); }, [place]);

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
    // Wrapping changes with the width.
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place);
    observer?.observe(textarea);
    follow();
    return () => {
      events.forEach((name) => textarea.removeEventListener(name, follow));
      document.removeEventListener('selectionchange', follow);
      textarea.removeEventListener('scroll', place);
      observer?.disconnect();
    };
  }, [textareaRef, place]);

  const playedState = played ? preview.stateOf(played.ids[0]) : 'idle';
  const state = paragraph && played?.number === paragraph.number ? playedState : 'idle';

  const playParagraph = async () => {
    const textarea = textareaRef.current;
    if (!textarea || saving) return;
    const value = textarea.value;
    const target = paragraphAt(value, textarea.selectionStart);
    if (!target) return;
    if (played?.number === target.number && (playedState === 'rendering' || playedState === 'playing')) {
      preview.stop();
      return;
    }
    preview.stop();
    setSaving(true);
    try {
      if (!(await save())) return;
      const script = await reload();
      const ids = lineIdsInRange(value, script.spans, target.start, target.end);
      if (ids.length === 0) return;
      setPlayed({ number: target.number, ids });
      void preview.play(ids);
    } catch (error) {
      console.error('Failed to play the paragraph', error);
    } finally {
      setSaving(false);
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
      void playRef.current();
    };
    textarea.addEventListener('keydown', onKeyDown);
    return () => textarea.removeEventListener('keydown', onKeyDown);
  }, [textareaRef]);

  if (!paragraph) return null;
  const busy = saving || state === 'rendering';
  const verb = busy ? 'Rendering' : state === 'playing' ? 'Pause' : 'Play';

  return (
    <>
      <button
        type="button"
        className="line-play line-play--active write-line-play"
        style={{ top }}
        aria-label={`${verb} paragraph ${paragraph.number}`}
        aria-keyshortcuts="Alt+Space"
        // Keeps the caret, and so the paragraph, where it is.
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => void playParagraph()}
      >
        {busy ? <LoaderCircle size={16} aria-hidden="true" className="animate-spin" />
          : state === 'playing' ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
      </button>
      <span className="sr-only" role="status">
        {state === 'rendering' ? 'Rendering this paragraph…' : state === 'playing' ? 'Playing' : ''}
      </span>
      {preview.errorMessage && <p className="write-line-play__error" role="alert">{preview.errorMessage}</p>}
    </>
  );
}
