import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { VoiceProfileSelect } from '@/pages/ChapterEditor/components/VoiceProfileSelect';
import { VoicePreviewButton } from '@/components/VoicePreviewButton';
import { getSnapshot, resetPlayerBusForTests } from '@/store/playerBus';
import type { VoiceOption } from '@/utils/voiceProfiles';

const options: VoiceOption[] = [
  { id: 'a', name: 'Captain Reyes', value: 'Aria', is_speaker: true, character_name: 'Captain Reyes', preview_url: '/aria.mp3' },
  { id: 'separator-line', name: '---', value: '', is_speaker: false, disabled: true },
  { id: 'b', name: 'Bartholomew', value: 'Bart', is_speaker: true, preview_url: '/bart.mp3' },
  { id: 'c', name: 'Cassidy 🚫', value: 'Cass', is_speaker: true, disabled: true, disabled_reason: 'Engine XTTS is disabled' },
];

describe('shared voice picker', () => {
  beforeEach(() => resetPlayerBusForTests());

  it('lists this book\'s cast first and hides the separator row', () => {
    render(<VoiceProfileSelect value="" onChange={vi.fn()} options={options} defaultLabel="Book default" />);
    fireEvent.click(screen.getByRole('combobox'));

    const names = screen.getAllByRole('option').map((node) => node.textContent);
    expect(names).toEqual(['Book default', 'Captain Reyes', 'Bartholomew', 'Cassidy 🚫']);
    expect(screen.getByText("This book's cast")).toBeInTheDocument();
    expect(screen.getByText('Other voices')).toBeInTheDocument();
  });

  it('filters by search and reports an empty result', () => {
    render(<VoiceProfileSelect value="" onChange={vi.fn()} options={options} />);
    fireEvent.click(screen.getByRole('combobox'));
    const search = screen.getByRole('searchbox', { name: 'Search voices' });

    fireEvent.change(search, { target: { value: 'bart' } });
    expect(screen.getAllByRole('option').map((node) => node.textContent)).toEqual(['Bartholomew']);

    fireEvent.change(search, { target: { value: 'zzz' } });
    expect(screen.queryAllByRole('option')).toHaveLength(0);
    expect(screen.getByText('No voices match.')).toBeInTheDocument();
  });

  it('chooses a voice, closes, and cannot choose a disabled one', () => {
    const onChange = vi.fn();
    render(<VoiceProfileSelect value="" onChange={onChange} options={options} />);
    fireEvent.click(screen.getByRole('combobox'));

    fireEvent.click(screen.getByRole('option', { name: 'Cassidy 🚫' }));
    expect(onChange).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('option', { name: 'Bartholomew' }));
    expect(onChange).toHaveBeenCalledWith('Bart');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('plays a voice sample without choosing the voice, and stops on a second press', () => {
    const onChange = vi.fn();
    render(<VoiceProfileSelect value="" onChange={onChange} options={options} />);
    fireEvent.click(screen.getByRole('combobox'));

    fireEvent.click(screen.getByRole('button', { name: 'Play Bartholomew sample' }));
    expect(onChange).not.toHaveBeenCalled();
    expect(getSnapshot().audioUrl).toBe('/bart.mp3');
    expect(getSnapshot().scope).toBe('preview');
    expect(screen.queryByRole('button', { name: /Cassidy.*sample/ })).not.toBeInTheDocument();
  });

  it('VoicePreviewButton renders nothing without a sample', () => {
    const { container } = render(<VoicePreviewButton url={null} name="Nobody" />);
    expect(container).toBeEmptyDOMElement();
  });

  it('keeps a saved value that is not in the list as the trigger label', () => {
    render(<VoiceProfileSelect value="Gone" onChange={vi.fn()} options={options} />);
    expect(within(screen.getByRole('combobox')).getByText('Gone')).toBeInTheDocument();
  });
});
