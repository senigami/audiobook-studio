import { describe, expect, it } from 'vitest';
import { cueFormFromPerformance, formatCueDisplay, performanceFromCueForm } from '@/pages/ChapterEditor/components/DirectorsConsole/CastTool/cueFormat';
import { cueData, isStageDirection, spanCue, stageDirectionData, wordBoundsAtOffset } from '@/pages/ChapterEditor/castBrush';
import type { ScriptSpan } from '@/types';

describe('cue display', () => {
  it('reads delivery then direction, split by a bar', () => {
    expect(formatCueDisplay({ delivery: { pace: 'slow', pitch: 'low', volume: null, pause_before_ms: null, pause_after_ms: null, emphasis: [] }, acting_note: 'voice catches' }))
      .toBe('[slowly · low | voice catches]');
    expect(formatCueDisplay({ delivery: { pace: 'slow', pitch: 'low', volume: null, pause_before_ms: null, pause_after_ms: null, emphasis: [] } })).toBe('[slowly · low]');
    expect(formatCueDisplay({ acting_note: 'voice catches' })).toBe('[voice catches]');
    expect(formatCueDisplay({ emotion: { primary: 'sad', secondary: [], intensity: 0.5 }, acting_note: 'quiet' })).toBe('[sad, quiet]');
    expect(formatCueDisplay({ delivery: { pace: 'halting', pitch: null, volume: 'soft', pause_before_ms: 400, pause_after_ms: null, emphasis: [] } }))
      .toBe('[halting · softly · pause 400 ms before]');
    expect(formatCueDisplay(null)).toBe('');
  });
});

describe('cue form round trip', () => {
  it('an empty form is no cue (saving it removes the cue)', () => {
    expect(performanceFromCueForm(cueFormFromPerformance(null))).toBeNull();
  });

  it('keeps only the fields that were set, clamps intensity, and survives a round trip', () => {
    const form = { ...cueFormFromPerformance(null), emotion: 'tense', intensity: 3, pace: 'fast', pauseAfterMs: '250', actingNote: ' under breath ' };
    const performance = performanceFromCueForm(form);
    expect(performance).toEqual({
      emotion: { primary: 'tense', secondary: [], intensity: 1 },
      delivery: { pace: 'fast', pitch: null, volume: null, pause_before_ms: null, pause_after_ms: 250, emphasis: [] },
      acting_note: 'under breath',
    });
    expect(performanceFromCueForm(cueFormFromPerformance(performance))).toEqual(performance);
  });

  it('preserves secondary emotion when editing a cue', () => {
    const original = { emotion: { primary: 'sad', secondary: ['tense'], intensity: 0.5 }, acting_note: 'old' };
    expect(performanceFromCueForm({ ...cueFormFromPerformance(original), actingNote: 'new' }, original)?.emotion?.secondary).toEqual(['tense']);
  });

  it('preserves spoken text when clearing a cue', () => {
    const existing = { kind: 'dialogue' as const, spoken_text: 'replacement', rendering: {}, performance: { acting_note: 'x' } };
    const span = { character_id: 'c', performance_data: existing };
    expect(cueData(span, null)?.spoken_text).toBe('replacement');
  });

  it('ignores a negative or non-numeric pause', () => {
    expect(performanceFromCueForm({ ...cueFormFromPerformance(null), pauseBeforeMs: '-5', actingNote: 'x' })).toEqual({ acting_note: 'x' });
  });
});

describe('cast brush payloads', () => {
  const span = (extra: Partial<ScriptSpan>): ScriptSpan => ({ id: 's', order_index: 0, text: 't', sanitized_text: 't', character_id: null, speaker_profile_name: null, status: 'draft', audio_file_path: null, audio_generated_at: null, char_count: 1, sanitized_char_count: 1, ...extra });

  it('a stage direction is kind stage_direction', () => {
    expect(stageDirectionData()).toEqual({ kind: 'stage_direction', rendering: {} });
    expect(isStageDirection(span({ performance_data: stageDirectionData() }))).toBe(true);
  });

  it('a cue keeps the line spoken: dialogue with a character, narration without; a stage direction becomes speech again', () => {
    const note = { acting_note: 'soft' };
    expect(cueData(span({ character_id: 'c' }), note)).toMatchObject({ kind: 'dialogue', performance: note });
    expect(cueData(span({}), note)).toMatchObject({ kind: 'narration', performance: note });
    expect(cueData(span({ performance_data: stageDirectionData() }), note)).toMatchObject({ kind: 'narration' });
    expect(spanCue(span({ performance_data: { kind: 'narration', rendering: {}, performance: note } }))).toEqual(note);
  });

  it('removing a cue keeps other performance fields', () => {
    const existing = { kind: 'dialogue' as const, rendering: { engine: 'xtts' }, performance: { acting_note: 'x' } };
    const cleared = cueData(span({ character_id: 'c', performance_data: existing }), null);
    expect(cleared?.performance).toBeNull();
    expect(cleared?.rendering).toEqual({ engine: 'xtts' });
  });
});

describe('word brush bounds', () => {
  it('finds the word under the caret, punctuation included, and nothing between two spaces', () => {
    expect(wordBoundsAtOffset('The guard laughed.', 6)).toEqual({ start: 4, end: 9 });
    expect(wordBoundsAtOffset('The guard laughed.', 3)).toEqual({ start: 0, end: 3 });
    expect(wordBoundsAtOffset('The guard laughed.', 17)).toEqual({ start: 10, end: 18 });
    expect(wordBoundsAtOffset('a  b', 2)).toBeNull();
  });
});
