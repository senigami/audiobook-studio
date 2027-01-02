import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '@/api';
import { emitToast, TOAST_UNDO_MS } from '@/utils/toast';
import { dropDraft, heldDraft } from './newChapterDraft';
import { dropUnsent, keepUnsent, sendUntilSaved, stopSending, takeAbandoned, unsentFor } from './unsentText';
import { askBeforeClosing } from '@/utils/paintsLeftSaving';
import { deriveChapterLifecycle } from '@/pages/Book/lib/chapterLifecycle';
import { forgetLostCharacter, keepLostCharacter, showKeptLostCharacter, tellLostCharacter, voicedLines, type VoicedLine } from '@/pages/Book/lib/lostCharacterNotice';
import type { ResyncPreviewData } from '@/pages/ChapterEditor/components/ResyncPreviewModal';
import type { Chapter } from '@/types';

type SaveState = 'idle' | 'editing' | 'saving' | 'saved' | 'error' | 'conflict';

// A text save names the revision it started from so the server can refuse it
// when the stored text has moved on. With no revision (the full chapter never
// loaded) there is nothing to check against, so the editor does not save at
// all: an unconditional write could overwrite text it never saw.
function textSave(chapter: Chapter, text: string) {
  return chapter.text_revision
    ? { text_content: text, base_revision: chapter.text_revision }
    : null;
}

// Studio may be restarting when the chapter opens. Without the full chapter
// nothing can be saved, so the read is tried until it lands. A failed autosave
// is tried again the same way.
const RETRY_MS = 2000;

const sameText = (a: string, b: string) => a.replace(/\r\n/g, '\n') === b.replace(/\r\n/g, '\n');

const isConflict = (error: unknown) => (error as { status?: number } | null)?.status === 409;

export function useChapterText(chapter: Chapter | null, onSaved?: () => Promise<void> | void, updateTick = 0) {
  const [loadedChapter, setLoadedChapter] = useState<Chapter | null>(chapter);
  const [text, setText] = useState(chapter?.text_content || '');
  // Set once the person types in this visit: only then may the box outlast a
  // blank server copy. The list copy it starts from may be old.
  const typedRef = useRef(false);
  const type = useCallback((value: string) => {
    typedRef.current = true;
    setText(value);
  }, []);
  const [loading, setLoading] = useState(false);
  const [waitingForServer, setWaitingForServer] = useState(false);
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [previewData, setPreviewData] = useState<ResyncPreviewData | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [resyncing, setResyncing] = useState(false);
  // True once the server refused a save as stale. The draft stays in the editor
  // and autosave pauses until the user loads the server copy.
  const [conflict, setConflict] = useState(false);

  // Refs so the autosave cleanup can flush with the latest values without
  // stale-closure issues.
  const pendingSaveRef = useRef(false);
  const latestTextRef = useRef(text);
  const latestChapterRef = useRef(loadedChapter);
  // The chapter this hook is on now. A save response for any other chapter
  // lands too late to adopt: taking it would point the editor at the old
  // chapter and autosave the new chapter's text into it.
  const currentChapterIdRef = useRef(chapter?.id ?? null);
  currentChapterIdRef.current = chapter?.id ?? null;
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);
  // The save in flight: one started beside it would be refused as stale
  // against our own write. It settles to the saved chapter or the error.
  const inFlightRef = useRef<{ text: string; done: Promise<{ chapter?: Chapter; error?: unknown }> } | null>(null);
  // Set while an explicit save holds autosave. Leaving then still writes the
  // draft, in a produced chapter too: the save was already asked for.
  const holdRef = useRef<object | null>(null);
  // Set once Play held an edit, until any save: leaving then owes the user a
  // word about dropped characters. `voiced` is the lines that had one.
  const askedRef = useRef<{ voiced: VoicedLine[] | null } | null>(null);
  // The text whose save the person cancelled. It is not sent until it changes.
  const declinedRef = useRef<string | null>(null);
  // The chapter whose kept text this visit wrote or put in the box.
  const keptHereRef = useRef<string | null>(null);
  // Texts sent without an answer, by chapter: the server may hold any of them.
  const unansweredRef = useRef(new Map<string, string[]>());
  // Goes up when a held autosave is waiting again, which restarts its timer.
  const [releasedTick, setReleasedTick] = useState(0);
  const conflictRef = useRef(conflict);
  conflictRef.current = conflict;

  useEffect(() => {
    let cancelled = false;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    setWaitingForServer(false);

    if (!chapter) {
      setLoadedChapter(null);
      setText('');
      setSaveState('idle');
      return;
    }

    setLoadedChapter(chapter);
    const draft = heldDraft(chapter.id);
    typedRef.current = draft !== undefined;
    declinedRef.current = null;
    takeAbandoned(chapter.id);
    setText(draft ?? (chapter.text_content || ''));
    setSaveState('idle');
    setConflict(false);
    setLoading(true);
    const leftSending = stopSending(chapter.id);
    const read = () => api.fetchChapter(chapter.id, chapter.project_id);
    const load = () => (leftSending ? leftSending.then(read) : read())
      .then((fullChapter) => {
        if (cancelled) return;
        setLoading(false);
        setWaitingForServer(false);
        setLoadedChapter(fullChapter);
        // Words typed into a blank chapter while it loaded stay.
        const keep = !fullChapter.text_content && typedRef.current;
        setText((box) => (keep ? box : fullChapter.text_content || ''));
        dropDraft(fullChapter.id);
        if (!keep) bringBack(fullChapter);
        void showKeptLostCharacter(fullChapter.id, fullChapter.text_content || '');
      })
      .catch((error) => {
        if (cancelled) return;
        console.error('Failed to load chapter text', error);
        if ((error as { status?: number } | null)?.status === 404) {
          setLoading(false);
          setWaitingForServer(false);
          return;
        }
        setWaitingForServer(true);
        retryTimer = setTimeout(() => { void load(); }, RETRY_MS);
      });
    void load();

    return () => {
      cancelled = true;
      clearTimeout(retryTimer);
    };
  }, [chapter?.id]);

  /** Shows text kept from an earlier visit, or offers it when the chapter has changed since. */
  const bringBack = (fullChapter: Chapter) => {
    const saved = fullChapter.text_content || '';
    const showing = () => currentChapterIdRef.current === fullChapter.id && mountedRef.current;
    const show = (value: string) => {
      if (showing()) type(value);
    };
    let offer = unsentFor(fullChapter.id, true);
    const unsent = unsentFor(fullChapter.id);
    if (unsent && sameText(unsent.text, saved)) {
      dropUnsent(fullChapter.id);
    } else if (unsent) {
      const unchanged = !unsent.offered && (!saved || unsent.base === fullChapter.text_revision || unsent.sent.some((sent) => sameText(sent, saved)));
      if (unchanged) {
        declinedRef.current = unsent.declined ? unsent.text : null;
        keptHereRef.current = fullChapter.id;
        show(unsent.text);
        emitToast('Your unsaved words are back.', { label: 'Use saved text', onClick: () => show(saved) }, { ms: TOAST_UNDO_MS });
      } else {
        offer = { ...unsent, offered: true };
        keepUnsent(fullChapter.id, offer, true);
        dropUnsent(fullChapter.id);
      }
    }
    if (!offer) return;
    if (sameText(offer.text, saved)) {
      dropUnsent(fullChapter.id, true);
      return;
    }
    const offered = offer;
    const accept = () => {
      if (!showing()) return;
      // Taken into the box, they are the draft from here on.
      keptHereRef.current = fullChapter.id;
      keepUnsent(fullChapter.id, { ...offered, offered: false });
      dropUnsent(fullChapter.id, true);
      type(offered.text);
    };
    emitToast(
      'You have unsaved words from an earlier visit.',
      { label: 'Bring them back', onClick: accept },
      { ms: TOAST_UNDO_MS, detail: 'The chapter changed since. They replace the text that is here now.' },
    );
  };

  const lifecycle = useMemo(
    () => (loadedChapter ? deriveChapterLifecycle(loadedChapter) : 'Draft'),
    [loadedChapter],
  );
  // A line retry lifts a chapter's error while it is open. Only the audio
  // fields are taken: the text and its revision belong to the draft.
  useEffect(() => {
    if (!chapter || loadedChapter?.id !== chapter.id || lifecycle !== 'Error') return;
    let cancelled = false;
    void api.fetchChapter(chapter.id, chapter.project_id)
      .then((fresh) => {
        if (cancelled || deriveChapterLifecycle(fresh) === 'Error') return;
        setLoadedChapter((current) => (current?.id === fresh.id ? {
          ...current,
          audio_status: fresh.audio_status,
          audio_file_path: fresh.audio_file_path,
          audio_generated_at: fresh.audio_generated_at,
          done_segments_count: fresh.done_segments_count,
          total_segments_count: fresh.total_segments_count,
          failed_segments_count: fresh.failed_segments_count,
        } : current));
      })
      .catch((error) => console.error('Failed to refresh the chapter status', error));
    return () => { cancelled = true; };
  }, [chapter?.audio_status, updateTick]);

  // Stale/Error chapters already have (or attempted) a production run, so edits
  // must go through the explicit resync flow rather than silently autosaving.
  // Failed lines alone leave no audio to protect, so they do not stop autosave.
  const production = useMemo(
    () => (loadedChapter ? deriveChapterLifecycle({ ...loadedChapter, failed_segments_count: 0 }) : 'Draft'),
    [loadedChapter],
  );
  const isProduced = production === 'Cast' || production === 'Rendered' || production === 'Stale' || production === 'Error';
  const originalText = loadedChapter?.text_content || '';
  const hasTextChanges = text.replace(/\r\n/g, '\n') !== originalText.replace(/\r\n/g, '\n');

  // Keep refs in sync so the cleanup closure always sees current values.
  useEffect(() => {
    latestTextRef.current = text;
  });
  useEffect(() => {
    latestChapterRef.current = loadedChapter;
  });

  // Replace the draft with the server's copy (the toast action).
  const loadServerCopy = async (chapterId: string, projectId: string) => {
    try {
      const fullChapter = await api.fetchChapter(chapterId, projectId);
      if (currentChapterIdRef.current !== chapterId) return;
      setLoadedChapter(fullChapter);
      setText(fullChapter.text_content || '');
      setConflict(false);
      setSaveState('idle');
    } catch (error) {
      console.error('Failed to load the server copy', error);
      emitToast("Couldn't load the server copy", undefined, { tone: 'error' });
    }
  };

  const reportConflict = (chapterId: string, projectId: string) => {
    setConflict(true);
    setSaveState('conflict');
    emitToast(
      'This chapter changed somewhere else',
      { label: 'Load server copy', onClick: () => { void loadServerCopy(chapterId, projectId); } },
      { tone: 'error', detail: 'Your edits are still here and are not saved.' },
    );
  };

  const reportConflictRef = useRef(reportConflict);
  reportConflictRef.current = reportConflict;

  /**
   * Every text save goes through here. A save whose answer was lost may still
   * have landed; the next one is then refused as stale against our own text.
   * When the server holds a text we sent, carry on from its revision.
   */
  const putText = async (chapterId: string, save: NonNullable<ReturnType<typeof textSave>>, options?: { keepalive: boolean }) => {
    const unanswered = unansweredRef.current.get(chapterId) ?? [];
    const put = async (body: typeof save) => {
      try {
        const saved = await (options ? api.updateChapter(chapterId, body, options) : api.updateChapter(chapterId, body));
        unansweredRef.current.delete(chapterId);
        return saved;
      } catch (error) {
        if (!isConflict(error) && !unanswered.includes(body.text_content)) {
          unansweredRef.current.set(chapterId, [...unanswered, body.text_content]);
        }
        throw error;
      }
    };
    try {
      return await put(save);
    } catch (error) {
      if (!isConflict(error) || unanswered.length === 0) throw error;
      const server = await api.fetchChapter(chapterId);
      const held = server.text_content || '';
      if (!server.text_revision || !unanswered.some((sent) => sameText(sent, held))) throw error;
      if (!sameText(held, save.text_content)) return put({ ...save, base_revision: server.text_revision });
      unansweredRef.current.delete(chapterId);
      return { status: 'ok', chapter: server, lost_assignments_count: 0 };
    }
  };

  const send = (chapterId: string, save: NonNullable<ReturnType<typeof textSave>>, options?: { keepalive: boolean }) => {
    const request = putText(chapterId, save, options);
    const entry = {
      text: save.text_content,
      done: request.then(
        (saved) => {
          if (latestChapterRef.current?.id === saved.chapter.id) latestChapterRef.current = saved.chapter;
          askedRef.current = null;
          declinedRef.current = null;
          // Newer words kept on leaving outlive this save.
          const unsent = unsentFor(saved.chapter.id);
          const boxSaved = keptHereRef.current === saved.chapter.id && sameText(latestTextRef.current, save.text_content);
          if (unsent && (boxSaved || sameText(unsent.text, save.text_content))) dropUnsent(saved.chapter.id);
          const offer = unsentFor(saved.chapter.id, true);
          if (offer && sameText(offer.text, save.text_content)) dropUnsent(saved.chapter.id, true);
          return { chapter: saved.chapter };
        },
        (error: unknown) => ({ error }),
      ),
    };
    inFlightRef.current = entry;
    void entry.done.then(() => { if (inFlightRef.current === entry) inFlightRef.current = null; });
    return request;
  };

  const onSavedRef = useRef(onSaved);
  useEffect(() => {
    onSavedRef.current = onSaved;
  });

  // Debounced autosave. The cleanup only cancels the timer: a keystroke re-runs
  // this effect, and that must restart the wait, never fire a save.
  useEffect(() => {
    if (!loadedChapter || isProduced || !hasTextChanges || conflict) {
      pendingSaveRef.current = false;
      return;
    }
    if (declinedRef.current !== null && sameText(declinedRef.current, text)) {
      pendingSaveRef.current = false;
      setSaveState('editing');
      return;
    }
    declinedRef.current = null;
    if (!loadedChapter.text_revision) {
      pendingSaveRef.current = false;
      setSaveState('error');
      return;
    }
    setSaveState('editing');
    pendingSaveRef.current = true;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const attempt = async () => {
      // A pagehide flush already sent this edit, or an explicit save is about to
      // send the newest text.
      if (!pendingSaveRef.current || holdRef.current) return;
      const earlier = inFlightRef.current;
      if (earlier) {
        const outcome = await earlier.done;
        // A save that landed changes the chapter, which starts this wait again
        // with the new revision.
        if (cancelled || outcome.chapter || isConflict(outcome.error) || !pendingSaveRef.current || holdRef.current) return;
      }
      pendingSaveRef.current = false;
      setSaveState('saving');
      try {
        const result = await send(loadedChapter.id, textSave(loadedChapter, text)!);
        if (currentChapterIdRef.current !== loadedChapter.id) return;
        setLoadedChapter(result.chapter);
        setSaveState('saved');
        await onSavedRef.current?.();
      } catch (error) {
        if (isConflict(error)) {
          if (currentChapterIdRef.current === loadedChapter.id) reportConflict(loadedChapter.id, loadedChapter.project_id);
          return;
        }
        console.error('Failed to autosave chapter text', error);
        setSaveState('error');
        // Refused outright (4xx): the same text would be refused again.
        const status = (error as { status?: number } | null)?.status ?? 0;
        if (cancelled || (status >= 400 && status < 500)) return;
        pendingSaveRef.current = true;
        timer = setTimeout(() => { void attempt(); }, RETRY_MS);
      }
    };
    timer = setTimeout(() => { void attempt(); }, 1500);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [hasTextChanges, isProduced, loadedChapter, text, conflict, releasedTick]);

  const draftDiffers = () => {
    const saved = latestChapterRef.current?.text_content || '';
    return latestTextRef.current.replace(/\r\n/g, '\n') !== saved.replace(/\r\n/g, '\n');
  };

  // True when leaving now would drop a draft: an edit waiting on the debounce,
  // or one an explicit save is holding. Ends any hold, so that save stands down.
  const takeUnsaved = () => {
    const waiting = pendingSaveRef.current || (holdRef.current !== null && draftDiffers());
    pendingSaveRef.current = false;
    holdRef.current = null;
    return waiting;
  };

  /** Keeps what is not known to be saved. True when there was something. */
  const keepText = (): boolean => {
    const current = latestChapterRef.current;
    if (!current || !draftDiffers()) {
      // Put back to the saved text by hand.
      if (current && keptHereRef.current === current.id) dropUnsent(current.id);
      return false;
    }
    keptHereRef.current = current.id;
    const text = latestTextRef.current;
    const inFlight = inFlightRef.current ? [inFlightRef.current.text] : [];
    keepUnsent(current.id, {
      text,
      base: current.text_revision ?? null,
      sent: [...(unansweredRef.current.get(current.id) ?? []), ...inFlight],
      declined: declinedRef.current !== null && sameText(declinedRef.current, text),
    });
    return true;
  };

  // Nothing is sending these words by itself, so closing the page is worth a question.
  const stuck = hasTextChanges && (isProduced || conflict || saveState === 'error');
  useEffect(() => (stuck ? askBeforeClosing() : undefined), [stuck]);

  // Flush on unmount or chapter change, so the last keystrokes are not lost.
  useEffect(() => {
    return () => {
      const leaving = latestChapterRef.current;
      const waiting = takeUnsaved();
      const letGo = leaving ? takeAbandoned(leaving.id) : false;
      const keptIt = !letGo && keepText();
      if (letGo && leaving) dropUnsent(leaving.id);
      if (!waiting || (leaving && !textSave(leaving, latestTextRef.current))) {
        // A save on its way with this very text needs no word about it.
        if (keptIt && inFlightRef.current?.text !== latestTextRef.current) {
          emitToast(`Your unsaved words in ${leaving?.title || 'the chapter'} are kept for when you come back.`);
        }
        return;
      }
      const pendingChapter = latestChapterRef.current;
      const pendingText = latestTextRef.current;
      const earlier = inFlightRef.current;
      const asked = askedRef.current;
      askedRef.current = null;
      if (!pendingChapter || !textSave(pendingChapter, pendingText)) return;
      const flush = async () => {
        let base = pendingChapter;
        if (earlier) {
          const outcome = await earlier.done;
          if (outcome.chapter && earlier.text === pendingText) return;
          base = outcome.chapter ?? base;
        }
        const result = await putText(base.id, textSave(base, pendingText)!);
        if (asked) await tellLostCharacter(base.id, base.title, result.lost_assignments_count, asked.voiced);
      };
      sendUntilSaved(pendingChapter.id, pendingChapter.title, flush, (error) => {
        emitToast(`Your last edits to ${pendingChapter.title || 'a chapter'} were not saved`, undefined, {
          tone: 'error',
          detail: isConflict(error)
            ? 'It changed somewhere else after you opened it. Open the chapter to get them back.'
            : 'Open the chapter to get them back.',
        });
      });
    };
  }, [chapter?.id]);

  // Closing the tab skips the unmount cleanup, so flush a waiting edit on
  // pagehide. keepalive lets the request finish after the page is gone.
  // Browsers refuse a keepalive body over about 64 KB, so a very long chapter
  // does not flush on close; the failure puts the edit back as waiting, so a
  // page restored from the back/forward cache still saves it.
  useEffect(() => {
    const flushOnPageHide = () => {
      const pendingChapter = latestChapterRef.current;
      keepText();
      const save = pendingChapter ? textSave(pendingChapter, latestTextRef.current) : null;
      if (!pendingChapter || !save || !takeUnsaved()) return;
      // Already on its way.
      if (inFlightRef.current?.text === save.text_content) return;
      if (askedRef.current?.voiced) {
        keepLostCharacter(pendingChapter.id, { title: pendingChapter.title, sentText: save.text_content, voiced: askedRef.current.voiced });
      }
      void send(pendingChapter.id, save, { keepalive: true })
        .then((result) => {
          // Restored from the back/forward cache: adopt the new revision so the
          // next save does not trip over this one.
          if (currentChapterIdRef.current !== pendingChapter.id) return;
          setLoadedChapter(result.chapter);
          setSaveState('saved');
          void showKeptLostCharacter(pendingChapter.id, result.chapter.text_content || '');
        })
        .catch((error) => {
          forgetLostCharacter(pendingChapter.id);
          if (currentChapterIdRef.current !== pendingChapter.id) return;
          if (isConflict(error)) {
            reportConflictRef.current(pendingChapter.id, pendingChapter.project_id);
            return;
          }
          console.error('Failed to save chapter text on pagehide', error);
          pendingSaveRef.current = true;
        });
    };
    window.addEventListener('pagehide', flushOnPageHide);
    return () => window.removeEventListener('pagehide', flushOnPageHide);
  }, []);

  /**
   * Before an explicit save (Write's Play): waits out an autosave in flight and
   * holds the waiting one, so only one save is ever on the way.
   */
  const holdAutosave = async (): Promise<'blocked' | 'unchanged' | 'changed'> => {
    pendingSaveRef.current = false;
    const hold = {};
    holdRef.current = hold;
    await inFlightRef.current?.done;
    const current = latestChapterRef.current;
    let state: 'blocked' | 'unchanged' | 'changed' = 'blocked';
    if (current && holdRef.current === hold) {
      if (conflictRef.current) reportConflict(current.id, current.project_id);
      else state = draftDiffers() ? 'changed' : 'unchanged';
    }
    if (state !== 'changed') holdRef.current = null;
    else if (current) {
      const asked: NonNullable<typeof askedRef.current> = { voiced: null };
      askedRef.current = asked;
      void voicedLines(current.id).then((voiced) => { asked.voiced = voiced; }, () => undefined);
    }
    return state;
  };

  /** False once the screen was left: the explicit save must not happen. */
  const isHolding = () => holdRef.current !== null;

  /**
   * The explicit save did not happen: the edit is waiting again, as before.
   * `sendSoon` restarts autosave after a failure. Cancel leaves it out: the
   * person just said no to this save, so it waits for the next key, and leaving
   * keeps it as a draft.
   */
  const releaseAutosave = ({ sendSoon }: { sendSoon: boolean }) => {
    holdRef.current = null;
    declinedRef.current = sendSoon ? null : latestTextRef.current;
    pendingSaveRef.current = sendSoon && !isProduced && !conflictRef.current && draftDiffers();
    if (sendSoon && pendingSaveRef.current) setReleasedTick((tick) => tick + 1);
  };

  const requestResyncPreview = async (): Promise<ResyncPreviewData | null> => {
    const target = latestChapterRef.current;
    if (!target || !draftDiffers()) return null;
    setPreviewLoading(true);
    setPreviewData(null);
    try {
      let result: ResyncPreviewData;
      let checked: string;
      // The save sends the newest text, so that is the text to check.
      do {
        checked = latestTextRef.current;
        result = await api.previewSourceTextResync(target.id, checked);
      } while (checked !== latestTextRef.current && currentChapterIdRef.current === target.id && mountedRef.current);
      setPreviewData(result);
      return result;
    } catch (error) {
      console.error('Preview failed', error);
      return null;
    } finally {
      setPreviewLoading(false);
    }
  };

  const confirmResync = async (render: boolean = true) => {
    const target = latestChapterRef.current;
    if (!target) return false;
    const save = textSave(target, latestTextRef.current);
    if (!save) {
      emitToast("Couldn't save: the chapter text did not finish loading", undefined, { tone: 'error' });
      return false;
    }
    setResyncing(true);
    try {
      const result = await send(target.id, save);
      holdRef.current = null;
      latestChapterRef.current = result.chapter;
      setLoadedChapter(result.chapter);
      setPreviewData(null);
      setSaveState('saved');
      // The sync keeps the rows (and audio) of unchanged lines and gives edited
      // or new lines fresh unrendered rows, so a plain queue (force=false)
      // renders only those: the render reuse gate validates each segment's
      // artifact and skips the ones still good (queue-jobs spec 3.7, #424).
      if (render) {
        try {
          await api.addProcessingQueue(
            result.chapter.project_id,
            result.chapter.id,
            0,
            result.chapter.speaker_profile_name || undefined,
            false,
          );
        } catch (queueError) {
          console.error('Failed to queue chapter after resync', queueError);
        }
      }
      await onSaved?.();
      return true;
    } catch (error) {
      if (isConflict(error)) {
        if (currentChapterIdRef.current === target.id) reportConflict(target.id, target.project_id);
        return false;
      }
      console.error('Resync save failed', error);
      emitToast("Couldn't save your changes", undefined, { tone: 'error' });
      return false;
    } finally {
      setResyncing(false);
    }
  };

  return {
    chapter: loadedChapter,
    text,
    setText: type,
    loading,
    waitingForServer,
    lifecycle,
    isProduced,
    saveState,
    conflict,
    hasTextChanges,
    previewData,
    previewLoading,
    resyncing,
    requestResyncPreview,
    confirmResync,
    holdAutosave,
    isHolding,
    releaseAutosave,
    clearPreview: () => setPreviewData(null),
  };
}
