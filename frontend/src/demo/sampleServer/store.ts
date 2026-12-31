/** The one mutable store behind every route: the recorded answers, edited in place. */

import { soundOf } from './clips';
import { loadAnswers } from './data';

export interface Store {
  answers: Record<string, any>;
  paused: boolean;
  nextId: number;
}


export const chapterOf = (store: Store, chapterId: string): any =>
  store.answers[`/api/chapters/${chapterId}`];

/** A chapter is answered twice (alone and in its book's list); both move together. */
export const patchChapter = (store: Store, chapterId: string, fields: Record<string, unknown>) => {
  const chapter = chapterOf(store, chapterId);
  if (!chapter) return;
  Object.assign(chapter, fields);
  const listed = store.answers[`/api/projects/${chapter.project_id}/chapters`] ?? [];
  Object.assign(listed.find((item: any) => item.id === chapterId) ?? {}, fields);
};

export const segmentsOf = (store: Store, chapterId: string): any[] =>
  store.answers[`/api/chapters/${chapterId}/segments`]?.segments ?? [];

export const charactersOf = (store: Store, projectId: string): any[] =>
  store.answers[`/api/projects/${projectId}/characters`]?.characters ?? [];

/** A line is answered as a segment and as a script span; both move together. */
export const patchLine = (store: Store, chapterId: string, lineId: string, fields: Record<string, any>) => {
  const segment = segmentsOf(store, chapterId).find(item => item.id === lineId);
  const span = store.answers[`/api/chapters/${chapterId}/script-view`]?.spans
    ?.find((item: any) => item.id === lineId);
  for (const key of ['character_id', 'speaker_profile_name', 'performance_data'] as const) {
    if (!(key in fields)) continue;
    if (segment) segment[key] = fields[key];
    if (span) span[key] = fields[key];
  }
  if (segment && 'character_id' in fields) {
    const projectId = chapterOf(store, chapterId)?.project_id;
    const character = charactersOf(store, projectId).find(item => item.id === fields.character_id);
    segment.character_name = character?.name ?? null;
    segment.character_color = character?.color ?? null;
    segment.character_speaker_profile_name = character?.speaker_profile_name ?? null;
  }
  if ('text_content' in fields) {
    // The chapter's own text holds the line too, and Write reads it from there.
    const chapter = chapterOf(store, chapterId);
    if (segment && chapter?.text_content) {
      patchChapter(store, chapterId, {
        text_content: chapter.text_content.replace(segment.text_content.trim(), () => String(fields.text_content).trim()),
      });
    }
    if (segment) segment.text_content = fields.text_content;
    if (span) Object.assign(span, { text: fields.text_content, sanitized_text: String(fields.text_content).trim() });
  }
  if ('audio_status' in fields) {
    if (segment) segment.audio_status = fields.audio_status;
    if (span) span.status = fields.audio_status === 'done' ? 'rendered' : 'draft';
  }
  for (const key of ['audio_file_path', 'audio_generated_at'] as const) {
    if (!(key in fields)) continue;
    if (segment) segment[key] = fields[key];
    if (span) span[key] = fields[key];
  }
};

export const chapterIdOfLine = (store: Store, lineId: string): string | undefined =>
  Object.keys(store.answers)
    .map(route => /^\/api\/chapters\/([^/]+)\/segments$/.exec(route)?.[1])
    .find(id => id && segmentsOf(store, id).some(item => item.id === lineId));

export const newId = (store: Store, prefix: string): string => `${prefix}-new-${store.nextId++}`;

export const createStore = (): Store => {
  const store: Store = { answers: loadAnswers(), paused: false, nextId: 1 };
  // Lines recorded as rendered point at the demo's own clips.
  for (const route of Object.keys(store.answers)) {
    const chapterId = /^\/api\/chapters\/([^/]+)\/segments$/.exec(route)?.[1];
    for (const line of chapterId ? segmentsOf(store, chapterId) : []) {
      if (line.audio_status === 'done') patchLine(store, chapterId!, line.id, { audio_file_path: soundOf(line) });
    }
  }
  return store;
};
