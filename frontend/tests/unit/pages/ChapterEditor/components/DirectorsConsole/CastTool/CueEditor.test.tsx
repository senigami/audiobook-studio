import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CueEditor } from '@/pages/ChapterEditor/components/DirectorsConsole/CastTool/CueEditor';

// #620: the arrow keys select in the Pace, Pitch and Volume controls (#610),
// so moving through the presets must not wipe a value typed under Other.
describe('CueEditor Other value (#620)', () => {
  const renderEditor = (initial: Parameters<typeof CueEditor>[0]['initial'] = null) => {
    const onSave = vi.fn();
    render(<CueEditor lineText="A line." initial={initial} anchor={null} onSave={onSave} onCancel={vi.fn()} />);
    return { onSave, pace: screen.getByRole('radiogroup', { name: 'Pace' }) };
  };

  it('stays where it opened when more messages arrive', () => {
    const root = document.documentElement.style;
    root.setProperty('--toast-stack-height', '60px');
    const editor = (anchor: DOMRect) => <CueEditor lineText="A line." initial={null} anchor={anchor} onSave={vi.fn()} onCancel={vi.fn()} />;
    const { rerender } = render(editor(new DOMRect(10, 10, 20, 20)));
    root.setProperty('--toast-stack-height', '190px');
    rerender(editor(new DOMRect(10, 10, 20, 20)));

    expect(screen.getByTestId('cue-editor').style.getPropertyValue('--toast-stack-height')).toBe('60px');
    root.removeProperty('--toast-stack-height');
  });

  it('keeps a typed Other value after arrowing onto a preset and back', async () => {
    const { onSave, pace } = renderEditor();
    const other = within(pace).getByRole('radio', { name: 'Other' });

    fireEvent.click(other);
    fireEvent.change(await screen.findByLabelText('Pace, other value'), { target: { value: '0.9x' } });

    // Arrow left onto Fast (selects it), then right back onto Other.
    fireEvent.keyDown(other, { key: 'ArrowLeft' });
    const fast = await within(pace).findByRole('radio', { name: 'Fast', checked: true });
    await waitFor(() => expect(screen.queryByLabelText('Pace, other value')).toBeNull());
    fireEvent.keyDown(fast, { key: 'ArrowRight' });

    expect(await within(pace).findByRole('radio', { name: 'Other', checked: true })).toBeInTheDocument();
    expect(await screen.findByLabelText('Pace, other value')).toHaveValue('0.9x');

    fireEvent.click(screen.getByTestId('cue-editor-save'));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(onSave.mock.calls[0][0]?.delivery?.pace).toBe('0.9x');
  });

  it('restores a saved custom value after choosing a preset and then Other again', async () => {
    const { onSave, pace } = renderEditor({ delivery: { pace: '+10%' } } as never);
    expect(screen.getByLabelText('Pace, other value')).toHaveValue('+10%');

    fireEvent.click(within(pace).getByRole('radio', { name: 'Slow' }));
    const other = await within(pace).findByRole('radio', { name: 'Other', checked: false });
    fireEvent.click(other);

    expect(await screen.findByLabelText('Pace, other value')).toHaveValue('+10%');
    fireEvent.click(screen.getByTestId('cue-editor-save'));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(onSave.mock.calls[0][0]?.delivery?.pace).toBe('+10%');
  });
});

describe('CueEditor with an engine that says what it acts', () => {
  const engine = (status: 'acts' | 'needs_setting') => ({
    engine_id: 'cloud', display_name: 'Cloud', status: 'ready', enabled: true,
    cue_support: {
      status, setting: 'model', values: ['new'], labels: { old: 'Old', new: 'New' },
      current: status === 'acts' ? 'new' : 'old', current_label: status === 'acts' ? 'New' : 'Old',
      recommended: 'new', recommended_label: 'New', unsupported: [],
    },
  }) as never;
  const open = (props: Partial<Parameters<typeof CueEditor>[0]>) => render(
    <CueEditor lineText="A line." initial={null} anchor={null} onSave={vi.fn()} onCancel={vi.fn()} {...props} />,
  );
  afterEach(() => vi.useRealTimers());

  it.each(['1', '01', '+1', '+1x', '100', '100.0', '100.0%', '+0%'])('does not promise a pace of %s, which is normal speed', (pace) => {
    open({ engine: engine('acts'), initial: { delivery: { pace } } as never });
    expect(screen.getByTestId('cue-editor-support')).not.toHaveTextContent('will act the cue');
  });

  it.each(['0.9x', '90', '+10%', '10x', '+100%'])('promises a pace of %s', (pace) => {
    open({ engine: engine('acts'), initial: { delivery: { pace } } as never });
    expect(screen.getByTestId('cue-editor-support')).toHaveTextContent('will act the cue');
  });

  it('frees the switch once the waiting renders end', async () => {
    vi.useFakeTimers();
    let busy = true;
    open({ engine: engine('needs_setting'), initial: { acting_note: 'softly' } as never, onUseRecommended: vi.fn(), onCheckBusy: async () => busy });
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(screen.getByRole('button', { name: 'Use New' })).toBeDisabled();
    busy = false;
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    expect(screen.getByRole('button', { name: 'Use New' })).toBeEnabled();
  });

  it('keeps focus in the editor when the switch button goes away', async () => {
    open({ engine: engine('needs_setting'), initial: { acting_note: 'softly' } as never, onUseRecommended: async () => {} });
    const use = screen.getByRole('button', { name: 'Use New' });
    use.focus();
    fireEvent.click(use);
    await screen.findByText(/New is on/);
    // Not on a button, or a second Enter would save and close the editor.
    expect(screen.getByTestId('cue-editor')).toHaveFocus();
  });
});
