import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CueEditor } from '@/pages/ChapterEditor/components/DirectorsConsole/CastTool/CueEditor';

// #620: the arrow keys select in the Pace, Pitch and Volume controls (#610),
// so moving through the presets must not wipe a value typed under Other.
describe('CueEditor Other value (#620)', () => {
  const renderEditor = (initial: Parameters<typeof CueEditor>[0]['initial'] = null) => {
    const onSave = vi.fn();
    render(<CueEditor lineText="A line." initial={initial} anchor={null} onSave={onSave} onCancel={vi.fn()} />);
    return { onSave, pace: screen.getByRole('radiogroup', { name: 'Pace' }) };
  };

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
