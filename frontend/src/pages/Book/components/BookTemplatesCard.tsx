import React, { useEffect, useState } from 'react';
import type { BookTemplateSummary, Project } from '@/types';
import { api } from '@/api';
import { SettingsGroup, SettingsRow } from '@/pages/Settings/components/SettingsComponents';

const plural = (count: number, noun: string): string => `${count} ${noun}${count === 1 ? '' : 's'}`;

/**
 * Templates on the Book stage: save this book's chapter list, cast and
 * settings for the next book in the series, and remove templates no longer wanted.
 */
export const BookTemplatesCard: React.FC<{ project: Project }> = ({ project }) => {
  const [templates, setTemplates] = useState<BookTemplateSummary[]>([]);
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => api.listTemplates())
      .then((found) => { if (!cancelled) setTemplates(found); })
      .catch(() => { if (!cancelled) setMessage('Templates could not be read.'); });
    return () => { cancelled = true; };
  }, []);

  const startNaming = () => {
    setName(`${project.series || project.name} template`);
    setMessage(null);
    setNaming(true);
  };

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      const saved = await api.saveProjectTemplate(project.id, name.trim());
      setTemplates((current) => [...current, saved.template].sort((a, b) => a.name.localeCompare(b.name)));
      setNaming(false);
      setMessage(`Saved "${saved.template.name}". Choose it under Start from when you make a new book.`);
    } catch (error) {
      setMessage(error instanceof Error && error.message ? error.message : 'The template could not be saved.');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (template: BookTemplateSummary) => {
    setBusy(true);
    try {
      await api.deleteTemplate(template.id);
      setTemplates((current) => current.filter((item) => item.id !== template.id));
      setMessage(`Deleted "${template.name}".`);
    } catch (error) {
      setMessage(error instanceof Error && error.message ? error.message : 'The template could not be deleted.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <SettingsGroup
      id="book-templates"
      title="Templates"
      footnote="A template keeps this book's chapter titles, cast with their voices, and settings. It never holds chapter text or audio."
    >
      {templates.map((template) => (
        <SettingsRow
          key={template.id}
          title={template.name}
          description={`${plural(template.chapter_count, 'chapter')} · ${plural(template.cast_count, 'character')}`}
          control={
            <button
              type="button"
              className="settings-row-btn"
              disabled={busy}
              aria-label={`Delete template ${template.name}`}
              onClick={() => void remove(template)}
            >
              Delete
            </button>
          }
        />
      ))}
      {naming ? (
        <form className="inset-nav-row inset-nav-row--static" onSubmit={save}>
          <div className="inset-nav-row__text">
            <label className="inset-nav-row__title" htmlFor="book-template-name">Template name</label>
            <input
              id="book-template-name"
              className="book-templates-card__name"
              value={name}
              autoFocus
              maxLength={120}
              onChange={(event) => setName(event.target.value)}
            />
          </div>
          <div className="inset-nav-row__trail">
            <button type="button" className="settings-row-btn" onClick={() => setNaming(false)}>Cancel</button>
            <button type="submit" className="settings-row-btn" disabled={busy || !name.trim()}>Save</button>
          </div>
        </form>
      ) : (
        <button type="button" className="inset-action-row" onClick={startNaming}>
          Save this book as a template
        </button>
      )}
      {message ? <p className="inset-footnote" role="status">{message}</p> : null}
    </SettingsGroup>
  );
};
