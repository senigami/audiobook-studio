import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CueEditor } from '@/pages/ChapterEditor/components/DirectorsConsole/CastTool/CueEditor';
import { cueIgnoredReason, cuePartialNote, engineForSpan, switchCueSetting } from '@/pages/ChapterEditor/components/DirectorsConsole/CastTool/cueSupport';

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
    fetchEngineBusy: vi.fn().mockResolvedValue(false),
    updateVoiceSettings: vi.fn(),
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

describe('a voice with its own model', () => {
  const support = {
    setting: 'model', values: ['m4'], default: 'm2', labels: { m2: 'Multilingual v2', m4: 'Eleven v4' },
    recommended: 'm4', recommended_label: 'Eleven v4',
  };
  const on = (current: string) => ({
    engine_id: 'e', display_name: 'Cloud', enabled: true, status: 'ready',
    cue_support: { ...support, current, current_label: support.labels[current as 'm2' | 'm4'], status: current === 'm4' ? 'acts' : 'needs_setting' },
  }) as never;
  // The shape GET /api/speaker-profiles answers with after a save through the settings route.
  const voice = (name: string, settings: object) => ({ name, engine: 'e', speaker_id: 's1', settings }) as never;
  const span = { id: 'l1', speaker_profile_name: 'Reader', character_id: null } as never;
  const lineEngine = (engineModel: string, settings: object) => engineForSpan(span, [], [voice('Reader', settings)], null, [on(engineModel)], []);

  it('is judged by its own model when the engine would act the cue', () => {
    const engine = lineEngine('m4', { model: 'm2' });
    expect(cueIgnoredReason(engine, cued)).toBe('This voice is set to Multilingual v2, which can’t act cues, so this line will read normally.');
    show({ engine, onUseRecommended: vi.fn() });
    expect(screen.getByRole('button', { name: 'Use Eleven v4 for this voice' })).toBeInTheDocument();
  });

  it('is judged by its own model when the engine would not', () => {
    show({ engine: lineEngine('m2', { model: 'm4' }), onUseRecommended: vi.fn() });
    expect(note()).toBe('This voice will act the cue.');
  });

  it('follows the engine when the voice saved nothing', () => {
    expect(cueIgnoredReason(lineEngine('m2', {}), cued)).toBe('Multilingual v2 can’t act cues, so this line will read normally.');
  });

  it('reads an empty saved value as the render does, as the built-in default', () => {
    expect(cueIgnoredReason(lineEngine('m4', { model: '' }), cued)).toContain('This voice is set to Multilingual v2');
  });

  it('finds the variant the render would use for a voice named without one', () => {
    const profiles = [voice('Reader - Angry', {}), voice('Reader - Calm', { model: 'm2' })];
    const speakers = [{ id: 's1', name: 'Reader', default_profile_name: 'Reader - Calm' }] as never;
    expect(engineForSpan(span, [], profiles, null, [on('m4')], speakers)?.cue_support?.status).toBe('needs_setting');
  });

  it('switches only the voice, leaving the engine alone', async () => {
    const api = { updateVoiceSettings: vi.fn().mockResolvedValue({}), updateEngineSettings: vi.fn(), verifyEngine: vi.fn(), fetchEngineBusy: vi.fn() };
    await switchCueSetting(api, lineEngine('m4', { model: 'm2' })!);
    expect(api.updateVoiceSettings).toHaveBeenCalledWith('Reader', { model: 'm4' });
    expect(api.updateEngineSettings).not.toHaveBeenCalled();
  });

  it('says so when the voice could not be saved', async () => {
    const api = { updateVoiceSettings: vi.fn().mockRejectedValue(new Error('500')), updateEngineSettings: vi.fn(), verifyEngine: vi.fn(), fetchEngineBusy: vi.fn() };
    await expect(switchCueSetting(api, lineEngine('m4', { model: 'm2' })!)).rejects.toThrow('Could not save this voice’s model. Nothing changed.');
  });
});

describe('switching while lines are waiting', () => {
  it('changes nothing', async () => {
    const api = { updateVoiceSettings: vi.fn(), updateEngineSettings: vi.fn(), verifyEngine: vi.fn(), fetchEngineBusy: vi.fn().mockResolvedValue(true) };
    await expect(switchCueSetting(api, engine(needs))).rejects.toThrow('Wait for the renders in the queue to finish');
    expect(api.updateEngineSettings).not.toHaveBeenCalled();
  });

  it('disables the button and says why', async () => {
    show({ engine: engine(needs), onUseRecommended: vi.fn(), onCheckBusy: () => Promise.resolve(true) });
    expect(await screen.findByText('Wait for the renders in the queue to finish, or cancel them, before switching.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Use Eleven v4' })).toBeDisabled();
  });
});

describe('a cue that would send nothing', () => {
  const tagged = engine(acts({ unsupported: ['pitch', 'intensity'] }));

  it.each([
    ['a pace of words and digits', { delivery: { pace: 'a bit 2x' } }, 'that pace'],
    ['a normal speed typed as a number', { delivery: { pace: '100%' } }, 'that pace'],
    ['an acting note with no letters', { acting_note: '?!' }, 'the acting note'],
  ])('is not promised for %s', (_, cue, field) => {
    expect(cueIgnoredReason(tagged, cue as never)).toBe(`Eleven v4 can’t act ${field}, so this line will read normally.`);
  });

  it.each(['0.9x', '90', '+10%'])('still promises a typed speed of %s', (pace) => {
    expect(cueIgnoredReason(tagged, { delivery: { pace } } as never)).toBeNull();
  });

  it('says a changed intensity is ignored, and nothing about the default', () => {
    const cue = (intensity: number) => ({ emotion: { primary: 'sad', intensity } }) as never;
    expect(cuePartialNote(tagged, cue(0.9))).toBe('Eleven v4 can’t act the intensity, so that part is ignored.');
    expect(cuePartialNote(tagged, cue(0.5))).toBeNull();
  });
});

describe('after a switch', () => {
  it('says earlier audio keeps its old sound', async () => {
    show({ engine: engine(needs), onUseRecommended: vi.fn().mockResolvedValue(undefined) });
    fireEvent.click(screen.getByRole('button', { name: 'Use Eleven v4' }));
    expect(await screen.findByText('Eleven v4 is on. Lines already rendered keep their old sound until you render them again.')).toBeInTheDocument();
  });
});
