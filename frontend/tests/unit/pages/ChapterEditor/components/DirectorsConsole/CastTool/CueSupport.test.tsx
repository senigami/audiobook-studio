import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CueEditor } from '@/pages/ChapterEditor/components/DirectorsConsole/CastTool/CueEditor';

const cued = { delivery: { volume: 'whisper' } } as never;
const engine = (support: object, name = 'ElevenLabs') => ({ engine_id: 'e', display_name: name, cue_support: support }) as never;
const needs = { status: 'needs_setting', setting: 'model', current_label: 'Multilingual v2', recommended: 'm4', recommended_label: 'Eleven v4' };

const show = (props: Partial<Parameters<typeof CueEditor>[0]>) =>
  render(<CueEditor lineText="A line." initial={cued} anchor={null} onSave={vi.fn()} onCancel={vi.fn()} {...props} />);
const note = () => screen.getByTestId('cue-editor-support').textContent;

describe('CueEditor volume menu', () => {
  it('offers Whisper to Shout and Other', () => {
    show({ initial: null });
    const options = Array.from(screen.getByLabelText<HTMLSelectElement>('Volume').options, (o) => o.text);
    expect(options).toEqual(['Whisper', 'Soft', 'Normal', 'Loud', 'Shout', 'Other…']);
  });

  it.each(['soft', 'loud'])('still shows a saved %s', (volume) => {
    show({ initial: { delivery: { volume } } as never });
    expect(screen.getByLabelText('Volume')).toHaveValue(volume);
  });

  it('keeps a saved custom value under Other', () => {
    show({ initial: { delivery: { volume: 'murmured' } } as never });
    expect(screen.getByLabelText('Volume, other value')).toHaveValue('murmured');
  });
});

describe('CueEditor support line', () => {
  it('says the voice will act the cue', () => {
    show({ engine: engine({ status: 'acts' }) });
    expect(note()).toBe('This voice will act the cue.');
  });

  it('names the model that cannot act, and switches it', async () => {
    const onUseRecommended = vi.fn().mockResolvedValue(undefined);
    show({ engine: engine(needs), onUseRecommended });
    expect(note()).toContain('Multilingual v2 can\u2019t act cues, so this line will read normally.');
    fireEvent.click(screen.getByRole('button', { name: 'Use Eleven v4' }));
    await waitFor(() => expect(onUseRecommended).toHaveBeenCalledOnce());
  });

  it('has no button when the model is not offered to this key', () => {
    show({ engine: engine({ ...needs, recommended: null, recommended_label: null }), onUseRecommended: vi.fn() });
    expect(screen.queryByRole('button', { name: /^Use / })).toBeNull();
  });

  it('names an engine that never acts cues', () => {
    show({ engine: engine({ status: 'none' }, 'XTTS') });
    expect(note()).toBe('XTTS can\u2019t act cues, so this line will read normally.');
  });

  it('says nothing without a cue', () => {
    show({ initial: null, engine: engine({ status: 'none' }) });
    expect(note()).toBe('');
  });
});
