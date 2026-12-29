import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CueEditor } from '@/pages/ChapterEditor/components/DirectorsConsole/CastTool/CueEditor';
import { cueIgnoredReason, switchCueSetting } from '@/pages/ChapterEditor/components/DirectorsConsole/CastTool/cueSupport';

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

const acts = (extra: object = {}) => ({ status: 'acts', current_label: 'Eleven v4', unsupported: ['pitch', 'volume_number'], ...extra });

describe('a cue the engine drops', () => {
  it('is not called acted when nothing in it is acted', () => {
    const cue = { delivery: { pitch: 'low' } } as never;
    show({ initial: cue, engine: engine(acts()) });
    expect(note()).toBe('Eleven v4 can\u2019t act pitch, so this line will read normally.');
    expect(cueIgnoredReason(engine(acts()), cue)).not.toBeNull();
  });

  it('names the ignored part and leaves the capsule alone', () => {
    const cue = { delivery: { pitch: 'low', volume: 'soft' } } as never;
    show({ initial: cue, engine: engine(acts()) });
    expect(note()).toBe('This voice will act the cue.Eleven v4 can\u2019t act pitch, so that part is ignored.');
    expect(cueIgnoredReason(engine(acts()), cue)).toBeNull();
  });

  it('counts a typed volume number the manifest lists', () => {
    show({ initial: { delivery: { volume: '+10%' } } as never, engine: engine(acts()) });
    expect(note()).toContain('will read normally');
  });

  it('never promises acting on an engine that is not ready', () => {
    show({ engine: { ...(engine(acts()) as object), status: 'unverified' } as never });
    expect(note()).toBe('ElevenLabs isn\u2019t ready, so this line can\u2019t be rendered yet. Check the Engines page.');
  });
});

describe('switching the model', () => {
  const target = engine(needs) as never;
  const calls = (...verified: boolean[]) => ({
    updateEngineSettings: vi.fn().mockResolvedValue({ verification_cleared: true }),
    verifyEngine: vi.fn(async () => ({ ok: verified.shift() })),
  });

  it('puts the old model back and verifies again when the new one fails', async () => {
    const api = calls(false, true);
    await expect(switchCueSetting(api, { ...(target as object), cue_support: { ...needs, current: 'm2' } } as never))
      .rejects.toThrow('Eleven v4 didn\u2019t work with this key. Still using Multilingual v2.');
    expect(api.updateEngineSettings.mock.calls).toEqual([['e', { model: 'm4' }], ['e', { model: 'm2' }]]);
    expect(api.verifyEngine).toHaveBeenCalledTimes(2);
  });

  it('shows a busy state, then the failure, in the editor', async () => {
    let fail: (error: Error) => void = () => {};
    show({ engine: engine(needs), onUseRecommended: () => new Promise<void>((_, reject) => { fail = reject; }) });
    fireEvent.click(screen.getByRole('button', { name: 'Use Eleven v4' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Checking Eleven v4');
    fail(new Error('Eleven v4 did not work.'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Eleven v4 did not work.');
  });
});

describe('editor layout', () => {
  it('keeps the footer outside the scrolling fields, so it never covers a focused one', () => {
    show({});
    const body = screen.getByTestId('cue-editor-fields');
    expect(body).toContainElement(screen.getByLabelText('Acting note'));
    expect(body).not.toContainElement(screen.getByTestId('cue-editor-save'));
  });
});
