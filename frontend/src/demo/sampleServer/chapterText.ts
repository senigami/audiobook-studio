/** A chapter text save: the chapter's lines are cut again from the new text. */

import { chapterOf, newId, patchChapter, segmentsOf, type Store } from './store';

/** A sentence or a quoted remark each, with the space after it, as the recorded lines are cut. */
const cut = (text: string): string[] => text.match(/\s*[^.!?]+[.!?]+["'\u201d\u2019)]*\s*|\s*[^.!?]+$/g) ?? [];

const blankLine = (chapterId: string, id: string) => ({
  id, chapter_id: chapterId, ai_suggested: 0, audio_file_path: null, audio_generated_at: null,
  audio_status: 'unprocessed', character_color: null, character_id: null, character_name: null,
  character_speaker_profile_name: null, locked: 0, needs_review: 0, performance_data: null, review_reasons: null,
  sanitized_text: null, speaker_basis: null, speaker_confidence: null, speaker_evidence: null,
  speaker_profile_name: null, text_hash: id,
});

const group = (lines: any[], order_index: number) => ({
  id: `batch_${lines[0].id}`, order_index, segment_ids: lines.map(line => line.id), span_ids: lines.map(line => line.id),
  estimated_work_weight: lines.reduce((sum, line) => sum + line.text_content.trim().length, 0),
  status: lines.every(line => line.audio_status === 'done') ? 'rendered' : 'draft',
  audio_file_path: lines[0].audio_file_path, asset_url: null,
});

/**
 * Sets the chapter's text and cuts its lines again. A line whose words are
 * still there keeps its id, voice and recording; new words become new lines.
 */
export const setChapterText = (store: Store, chapterId: string, text: string) => {
  const before = segmentsOf(store, chapterId);
  let from = 0;
  let offset = 0;
  const lines = cut(text).filter(piece => piece.trim()).map((piece) => {
    const at = before.findIndex((line, index) => index >= from && line.text_content.trim() === piece.trim());
    if (at >= 0) from = at + 1;
    const line = {
      ...(at >= 0 ? before[at] : blankLine(chapterId, newId(store, 'seg'))),
      text_content: piece, start_offset: offset, end_offset: offset + piece.length,
    };
    offset += piece.length;
    return line;
  });

  // One paragraph for each run of lines up to a line break.
  const paragraphs: { id: string; span_ids: string[] }[] = [];
  lines.forEach((line, index) => {
    if (index === 0 || lines[index - 1].text_content.includes('\n')) paragraphs.push({ id: `para_${line.id}`, span_ids: [] });
    paragraphs.at(-1)!.span_ids.push(line.id);
  });
  const batches = lines.map((line, index) => group([line], index));

  store.answers[`/api/chapters/${chapterId}/segments`] = { segments: lines };
  store.answers[`/api/chapters/${chapterId}/script-view`] = {
    chapter_id: chapterId, base_revision_id: newId(store, 'rev'), paragraphs,
    spans: lines.map((line, order_index) => ({
      id: line.id, order_index, paragraph_id: `p_${line.id}`, text: line.text_content,
      sanitized_text: line.text_content.trim(), char_count: line.text_content.length,
      sanitized_char_count: line.text_content.trim().length, status: line.audio_status === 'done' ? 'rendered' : 'draft',
      character_id: line.character_id, speaker_profile_name: line.speaker_profile_name,
      performance_data: line.performance_data, audio_file_path: line.audio_file_path,
      audio_generated_at: line.audio_generated_at,
    })),
    render_batches: batches, audio_groups: batches,
  };
  const done = lines.filter(line => line.audio_status === 'done').length;
  const chapter = chapterOf(store, chapterId);
  patchChapter(store, chapterId, {
    text_content: text, text_revision: newId(store, 'rev'), text_last_modified: Date.now() / 1000,
    char_count: text.length, word_count: text.split(/\s+/).filter(Boolean).length,
    predicted_audio_length: Math.ceil(text.length / 15),
    total_segments_count: lines.length, done_segments_count: done,
    // The chapter's own recording no longer says these words.
    ...(chapter.audio_status === 'done' && done < lines.length ? { audio_status: 'unprocessed' } : {}),
  });
};
