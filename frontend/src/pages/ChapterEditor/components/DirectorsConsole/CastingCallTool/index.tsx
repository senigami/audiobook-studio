import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Radar } from 'lucide-react';
import { useParams } from 'react-router-dom';
import type { DirectorsTool } from '../types';
import { api, type CastingChoice, type CastingSpeaker, type CastingSuggestions } from '@/api';
import type { ScriptSpan } from '@/types';
import { useBookDataContext } from '@/pages/Book/BookDataContext';
import { withIdentityColors } from '@/utils/characterColors';
import { ChapterLines } from '../ChapterLines';
import { useChapterScript } from '../useChapterScript';
import { InspectorContent, useCompactInspector, useWorkspaceBridge, useWorkspaceStatus } from '../WorkspaceContext';
import { CastingChoices } from './CastingChoices';
import { guessFor, isUnsure, speakerColors, speakerFor, speakerKey, type CastingLine } from './speakers';

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

function reason(error: unknown, fallback: string): string {
  return error instanceof Error && error.message && error.message !== 'Request failed' ? error.message : fallback;
}

const notNavigable = () => false;

/**
 * Casting Call: the chapter's text with each suggested speaker marked on its
 * quotation. Clicking a quotation changes the suggestion; nothing in the book
 * changes until the listener accepts. A line that already has a character or a
 * voice is never offered.
 */
const CastingCallBody: React.FC = () => {
  const { reload: reloadBook, characters: bookCharacters } = useBookDataContext();
  const { chapterId } = useParams<{ chapterId?: string }>();
  const { script, reload: reloadScript } = useChapterScript(chapterId ?? null);
  const bridge = useWorkspaceBridge();
  const compact = useCompactInspector();
  const [found, setFound] = useState<CastingSuggestions | null>(null);
  const [choices, setChoices] = useState<ReadonlyMap<string, CastingSpeaker | null>>(new Map());
  const [openId, setOpenId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const quotes = useRef(new Map<string, HTMLElement>());
  const chapterRef = useRef(chapterId);

  useWorkspaceStatus({ lines: script?.spans.length });

  const load = useCallback(async (id: string) => {
    try {
      const data = await api.fetchCastingSuggestions(id);
      if (chapterRef.current !== id) return;
      setFound(data);
      setLoadError(null);
    } catch (error) {
      if (chapterRef.current === id) setLoadError(reason(error, 'The suggestions could not be loaded.'));
    }
  }, []);

  useEffect(() => {
    chapterRef.current = chapterId;
    setFound(null);
    setChoices(new Map());
    setOpenId(null);
    setMessage(null);
    if (chapterId) void load(chapterId);
  }, [chapterId, load]);

  const cast = useMemo(() => withIdentityColors(bookCharacters ?? []), [bookCharacters]);
  const castSpeakers = useMemo(() => cast.map((character) => ({ name: character.name, character_id: character.id })), [cast]);
  const lines = useMemo(() => found?.lines ?? [], [found]);

  const color = useMemo(() => {
    const speakers = [
      ...(found?.characters ?? []),
      ...(found?.lines ?? []).flatMap((line) => line.likely),
      ...[...choices.values()].filter((speaker): speaker is CastingSpeaker => speaker !== null),
    ];
    return speakerColors(cast, speakers);
  }, [cast, found, choices]);

  const accepted = found ? lines.filter((line) => speakerFor(line, found, choices)) : [];
  const unsure = lines.filter((line) => isUnsure(line, choices));

  const open = useCallback((id: string) => {
    const element = quotes.current.get(id);
    if (!element) return;
    element.scrollIntoView?.({ block: 'center' });
    setAnchor(element);
    setOpenId(id);
  }, []);

  const close = useCallback((returnFocus: boolean) => {
    setOpenId((current) => {
      if (returnFocus && current) quotes.current.get(current)?.focus();
      return null;
    });
  }, []);

  const nextUnsure = () => {
    const order = lines.map((line) => line.id);
    const from = openId ? order.indexOf(openId) : -1;
    const next = unsure.find((line) => order.indexOf(line.id) > from) ?? unsure[0];
    if (next) open(next.id);
  };

  const accept = async () => {
    if (!chapterId || accepted.length === 0) return;
    setBusy(true);
    setMessage(null);
    setOpenId(null);
    const picked: Record<string, CastingChoice> = {};
    accepted.forEach((line) => {
      const speaker = choices.get(line.id);
      if (speaker) picked[line.id] = speaker.character_id ? { character_id: speaker.character_id } : { name: speaker.name };
    });
    try {
      const done = await api.acceptCastingSuggestions(chapterId, accepted.map((line) => line.id), picked);
      const parts = [`${plural(done.applied, 'line', 'lines')} cast.`];
      if (done.created_characters.length > 0) parts.push(`New in the cast: ${done.created_characters.join(', ')}.`);
      if (done.skipped > 0) parts.push(`${plural(done.skipped, 'line was', 'lines were')} left alone because the chapter had changed.`);
      setMessage(parts.join(' '));
      await reloadBook?.();
      setChoices(new Map());
      await Promise.all([load(chapterId), reloadScript()]);
    } catch (error) {
      setMessage(reason(error, 'The suggestions could not be applied.'));
      if ((error as { status?: number } | null)?.status === 409) {
        await Promise.all([load(chapterId), reloadScript()]);
      }
    } finally {
      setBusy(false);
    }
  };

  const renderQuote = (line: CastingLine, text: string) => {
    if (!found) return text;
    const speaker = speakerFor(line, found, choices);
    const questioned = isUnsure(line, choices);
    const shown = speaker ?? (questioned ? guessFor(line, found) : null);
    const label = questioned
      ? `Unsure${shown ? `, perhaps ${shown.name}` : ''}`
      : shown?.name ?? 'No one';
    return (
      <span
        key={line.id}
        role="button"
        tabIndex={0}
        className={[
          'casting-quote',
          questioned ? 'casting-quote--unsure' : shown ? '' : 'casting-quote--none',
          openId === line.id ? 'casting-quote--open' : '',
        ].filter(Boolean).join(' ')}
        style={shown ? ({ '--speaker': color(shown) } as React.CSSProperties) : undefined}
        aria-haspopup="dialog"
        aria-expanded={openId === line.id}
        aria-label={`${text} ${label}. Change speaker`}
        data-testid={`quote-${line.id}`}
        ref={(element) => {
          if (element) quotes.current.set(line.id, element);
          else quotes.current.delete(line.id);
        }}
        onClick={() => (openId === line.id ? close(false) : open(line.id))}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' && event.key !== ' ') return;
          event.preventDefault();
          open(line.id);
        }}
      >
        {text}
        {questioned ? <span className="casting-quote__flag">Unsure</span> : null}
      </span>
    );
  };

  // Offsets count code points, as the server slices them.
  const renderText = (span: ScriptSpan): React.ReactNode => {
    const here = lines.filter((line) => line.segment_id === span.id).sort((a, b) => a.start_offset - b.start_offset);
    if (here.length === 0) return span.text;
    const chars = Array.from(span.text);
    const parts: React.ReactNode[] = [];
    let at = 0;
    here.forEach((line) => {
      parts.push(chars.slice(at, line.start_offset).join(''));
      parts.push(renderQuote(line, chars.slice(line.start_offset, line.end_offset).join('')));
      at = line.end_offset;
    });
    parts.push(chars.slice(at).join(''));
    return parts;
  };

  const groups = new Map<string, { speaker: CastingSpeaker; lines: number; unsure: number }>();
  let unnamed = 0;
  lines.forEach((line) => {
    const speaker = found && (speakerFor(line, found, choices) ?? (isUnsure(line, choices) ? guessFor(line, found) : null));
    if (!speaker) {
      if (isUnsure(line, choices)) unnamed += 1;
      return;
    }
    const key = speakerKey(speaker);
    const group = groups.get(key) ?? { speaker, lines: 0, unsure: 0 };
    group.lines += 1;
    group.unsure += isUnsure(line, choices) ? 1 : 0;
    groups.set(key, group);
  });

  const openLine = lines.find((line) => line.id === openId);

  return (
    <div className="casting-call" data-testid="casting-call-tool" ref={setContainer}>
      {loadError ? <p className="casting-call__note" role="alert">{loadError}</p> : null}
      {(!found || !script) && !loadError ? <p className="casting-call__note" role="status">Reading the chapter…</p> : null}
      {found && script && lines.length === 0 ? (
        <p className="casting-call__note" role="status">
          No suggestions. Either every tagged quotation is already cast, or this chapter has no dialogue tags to read.
        </p>
      ) : null}
      {script ? (
        <ChapterLines
          script={script}
          characters={cast}
          label="Chapter text with suggested speakers. Tab moves between marked quotations."
          isNavigable={notNavigable}
          onActivate={() => undefined}
          renderText={renderText}
          testId="casting-text"
        />
      ) : null}

      {openLine && found ? (
        <CastingChoices
          key={openLine.id}
          line={openLine}
          current={speakerFor(openLine, found, choices)}
          unsure={isUnsure(openLine, choices)}
          cast={castSpeakers}
          anchor={anchor}
          container={container}
          onChoose={(speaker) => {
            setChoices((current) => new Map(current).set(openLine.id, speaker));
            close(true);
          }}
          onClose={close}
        />
      ) : null}

      <InspectorContent>
        <div className="casting-call__inspector">
          {!compact ? (
            <>
              <h2 className="workspace-inspector__caption">Casting Call</h2>
              <p className="inset-footnote">
                Colored lines show who Studio thinks is speaking. Click a line to change it. Nothing changes until you accept.
              </p>
              {groups.size > 0 || unnamed > 0 ? (
                <ul className="casting-call__speakers" aria-label="Suggested speakers">
                  {[...groups.entries()].map(([key, group]) => (
                    <li key={key}>
                      <i style={{ background: color(group.speaker) }} aria-hidden="true" />
                      <span>
                        <strong>{group.speaker.name}</strong>
                        <small>
                          {plural(group.lines, 'line', 'lines')}
                          {group.unsure ? `, ${group.unsure} unsure` : ''}
                          {group.speaker.character_id ? ' · in cast' : ' · new'}
                        </small>
                      </span>
                    </li>
                  ))}
                  {unnamed > 0 ? (
                    <li>
                      <i aria-hidden="true" />
                      <span>
                        <strong>Unsure</strong>
                        <small>{plural(unnamed, 'line', 'lines')} with no guess</small>
                      </span>
                    </li>
                  ) : null}
                </ul>
              ) : null}
            </>
          ) : null}
          <button type="button" className="btn-primary casting-call__accept" disabled={busy || accepted.length === 0} onClick={() => void accept()}>
            {accepted.length === 0 ? 'Accept' : `Accept ${plural(accepted.length, 'line', 'lines')}`}
          </button>
          {unsure.length > 0 ? (
            <button type="button" className="inspector-btn inspector-btn--accent casting-call__next" onClick={nextUnsure}>
              Next unsure line ({unsure.length})
            </button>
          ) : null}
          {bridge?.switchMode && !compact ? (
            <button type="button" className="inspector-btn inspector-btn--plain casting-call__next" onClick={() => bridge.switchMode?.('cast')}>
              Cancel
            </button>
          ) : null}
          {message ? <p className="inset-footnote" role="status">{message}</p> : null}
        </div>
      </InspectorContent>
    </div>
  );
};

export const CastingCallTool: DirectorsTool = {
  id: 'casting-call',
  label: 'Casting Call',
  description: 'Casting Call: suggest who speaks each line',
  icon: Radar,
  component: CastingCallBody,
  demoPlaceholder: false,
  group: 'tool',
  phone: true,
};
