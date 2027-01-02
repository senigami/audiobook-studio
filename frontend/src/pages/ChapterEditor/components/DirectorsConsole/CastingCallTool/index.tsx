import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Radar } from 'lucide-react';
import { useParams } from 'react-router-dom';
import type { DirectorsTool } from '../types';
import { api, type CastingSuggestions } from '@/api';
import { useBookDataContext } from '@/pages/Book/BookDataContext';
import { StatusCapsule } from '@/components/ui/StatusCapsule';
import { SettingsGroup } from '@/pages/Settings/components/SettingsComponents';
import { InspectorContent } from '../WorkspaceContext';

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

function reason(error: unknown, fallback: string): string {
  return error instanceof Error && error.message && error.message !== 'Request failed' ? error.message : fallback;
}

/** A character row's tick follows its lines: on, off, or some of them. */
function GroupCheckbox({ label, checked, mixed, onChange }: { label: string; checked: boolean; mixed: boolean; onChange: () => void }) {
  const ref = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    if (ref.current) ref.current.indeterminate = mixed;
  }, [mixed]);
  return <input ref={ref} type="checkbox" aria-label={label} checked={checked} onChange={onChange} />;
}

/**
 * Casting Call: reads the chapter's dialogue tags and suggests who speaks each
 * quotation. Suggestions are only a list until the listener accepts some;
 * a line that already has a character or a voice is never offered.
 */
const CastingCallBody: React.FC = () => {
  const { reload: reloadBook } = useBookDataContext();
  const { chapterId } = useParams<{ chapterId?: string }>();
  const [found, setFound] = useState<CastingSuggestions | null>(null);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const chapterRef = useRef(chapterId);

  const load = useCallback(async (id: string) => {
    try {
      const data = await api.fetchCastingSuggestions(id);
      if (chapterRef.current !== id) return;
      setFound(data);
      // A tag that names the speaker starts ticked; a pronoun guess does not.
      setPicked(new Set(data.lines.filter((line) => !line.unsure).map((line) => line.id)));
      setLoadError(null);
    } catch (error) {
      if (chapterRef.current === id) setLoadError(reason(error, 'The suggestions could not be loaded.'));
    }
  }, []);

  useEffect(() => {
    chapterRef.current = chapterId;
    setFound(null);
    setMessage(null);
    if (chapterId) void load(chapterId);
  }, [chapterId, load]);

  const groups = useMemo(() => (found?.characters ?? []).map((character) => ({
    character,
    lines: (found?.lines ?? []).filter((line) => line.name === character.name),
  })), [found]);

  const toggle = (ids: string[], on: boolean) => setPicked((current) => {
    const next = new Set(current);
    ids.forEach((id) => (on ? next.add(id) : next.delete(id)));
    return next;
  });

  const accept = async () => {
    if (!chapterId || picked.size === 0) return;
    setBusy(true);
    setMessage(null);
    try {
      const done = await api.acceptCastingSuggestions(chapterId, [...picked]);
      const parts = [`${plural(done.applied, 'line', 'lines')} cast.`];
      if (done.created_characters.length > 0) parts.push(`New in the cast: ${done.created_characters.join(', ')}.`);
      if (done.skipped > 0) parts.push(`${plural(done.skipped, 'line was', 'lines were')} left alone because the chapter had changed.`);
      setMessage(parts.join(' '));
      await Promise.all([load(chapterId), reloadBook?.()]);
    } catch (error) {
      setMessage(reason(error, 'The suggestions could not be applied.'));
      if ((error as { status?: number } | null)?.status === 409) await load(chapterId);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="casting-call" data-testid="casting-call-tool">
      <p className="casting-call__intro">
        Casting Call reads the dialogue tags in this chapter, such as “said Marcus”, and suggests who is speaking.
        Nothing is assigned until you accept it.
      </p>
      {loadError ? <p className="casting-call__intro" role="alert">{loadError}</p> : null}
      {!found && !loadError ? <p className="casting-call__intro" role="status">Reading the chapter…</p> : null}
      {found && groups.length === 0 ? (
        <p className="casting-call__intro" role="status">
          No suggestions. Either every tagged quotation is already cast, or this chapter has no dialogue tags to read.
        </p>
      ) : null}

      {groups.map(({ character, lines }, index) => {
        const ids = lines.map((line) => line.id);
        const on = ids.filter((id) => picked.has(id)).length;
        return (
          <SettingsGroup key={character.name} id={`casting-call-${index}`} title={character.name}>
            <label className="inset-nav-row casting-call__row">
              <GroupCheckbox
                label={`Accept every line suggested for ${character.name}`}
                checked={on === ids.length}
                mixed={on > 0 && on < ids.length}
                onChange={() => toggle(ids, on !== ids.length)}
              />
              <span className="inset-nav-row__text">
                <span className="inset-nav-row__title">{plural(lines.length, 'line', 'lines')}</span>
                <span className="inset-nav-row__sub">
                  {character.character_id ? `${character.name} is already in your cast` : `${character.name} would be added to your cast`}
                </span>
              </span>
              <span className="inset-nav-row__trail">
                <StatusCapsule tone="neutral">{character.character_id ? 'In cast' : 'New'}</StatusCapsule>
              </span>
            </label>
            {lines.map((line) => (
              <label key={line.id} className="inset-nav-row casting-call__row casting-call__row--line">
                <input
                  type="checkbox"
                  aria-label={`Give ${line.quote} to ${character.name}`}
                  checked={picked.has(line.id)}
                  onChange={(event) => toggle([line.id], event.target.checked)}
                />
                <span className="inset-nav-row__text">
                  <span className="inset-nav-row__title casting-call__quote">{line.quote}</span>
                  <span className="inset-nav-row__sub">
                    {line.unsure
                      ? `The tag is a pronoun. ${character.name} was the last speaker named.`
                      : `The dialogue tag names ${character.name}.`}
                  </span>
                </span>
                {line.unsure ? (
                  <span className="inset-nav-row__trail"><StatusCapsule tone="warning">Unsure</StatusCapsule></span>
                ) : null}
              </label>
            ))}
          </SettingsGroup>
        );
      })}

      <InspectorContent>
        <div className="casting-call__inspector">
          <h2 className="workspace-inspector__caption">Casting Call</h2>
          <p className="inset-footnote">
            Tick the lines you agree with. Lines you already cast are never changed, and a quotation with no tag gets no suggestion.
          </p>
          <button type="button" className="btn-primary casting-call__accept" disabled={busy || picked.size === 0} onClick={() => void accept()}>
            {picked.size === 0 ? 'Accept' : `Accept ${plural(picked.size, 'line', 'lines')}`}
          </button>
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
};
