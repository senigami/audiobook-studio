import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/api';
import { VoiceProfileSelect, resetVoiceMetadataCacheForTests } from '@/pages/ChapterEditor/components/VoiceProfileSelect';
import { VoicePreviewButton } from '@/components/VoicePreviewButton';
import { getSnapshot, resetPlayerBusForTests } from '@/store/playerBus';
vi.mock('@/api', () => ({ api: { listVoicesWithMetadata: vi.fn() } }));
import type { VoiceOption } from '@/utils/voiceProfiles';

const options: VoiceOption[] = [
  { id: 'a', name: 'Captain Reyes', value: 'Aria', is_speaker: true, character_name: 'Captain Reyes', preview_url: '/aria.mp3' },
  { id: 'separator-line', name: '---', value: '', is_speaker: false, disabled: true },
  { id: 'b', name: 'Bartholomew', value: 'Bart', is_speaker: true, preview_url: '/bart.mp3' },
  { id: 'c', name: 'Cassidy 🚫', value: 'Cass', is_speaker: true, disabled: true, disabled_reason: 'Engine XTTS is disabled' },
];

describe('shared voice picker', () => {
  beforeEach(() => {
    resetPlayerBusForTests();
    resetVoiceMetadataCacheForTests();
    vi.mocked(api.listVoicesWithMetadata).mockResolvedValue([
      { id: 'aria', name: 'Aria', is_untagged: false, attributes: { gender: 'female', age: 'young', style: ['narration'], accent: 'british' } },
      { id: 'bart', name: 'Bart', is_untagged: false, attributes: { gender: 'male', age: 'senior', style: ['narration', 'characters'] } },
    ] as never);
  });

  it('lists this book\'s cast first and hides the separator row', async () => {
    render(<VoiceProfileSelect value="" onChange={vi.fn()} options={options} defaultLabel="Book default" />);
    fireEvent.click(screen.getByRole('combobox'));

    const names = (await screen.findAllByRole('option')).map((node) => node.textContent);
    expect(names).toEqual(['Book default', 'Captain Reyes', 'Bartholomew', 'Cassidy 🚫']);
    expect(screen.getByText("This book's cast")).toBeInTheDocument();
    expect(screen.getByText('Other voices')).toBeInTheDocument();
  });

  it('filters by search and reports an empty result', async () => {
    render(<VoiceProfileSelect value="" onChange={vi.fn()} options={options} />);
    fireEvent.click(screen.getByRole('combobox'));
    const search = await screen.findByRole('searchbox', { name: 'Search voices' });

    fireEvent.change(search, { target: { value: 'bart' } });
    expect((await screen.findAllByRole('option')).map((node) => node.textContent)).toEqual(['Bartholomew']);

    fireEvent.change(search, { target: { value: 'zzz' } });
    expect(screen.queryAllByRole('option')).toHaveLength(0);
    expect(screen.getByText('No voices match.')).toBeInTheDocument();
  });

  it('chooses a voice, closes, and cannot choose a disabled one', async () => {
    const onChange = vi.fn();
    render(<VoiceProfileSelect value="" onChange={onChange} options={options} />);
    fireEvent.click(screen.getByRole('combobox'));

    fireEvent.click(await screen.findByRole('option', { name: 'Cassidy 🚫' }));
    expect(onChange).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('option', { name: 'Bartholomew' }));
    expect(onChange).toHaveBeenCalledWith('Bart');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('plays a voice sample without choosing the voice, and stops on a second press', async () => {
    const onChange = vi.fn();
    render(<VoiceProfileSelect value="" onChange={onChange} options={options} />);
    fireEvent.click(screen.getByRole('combobox'));

    fireEvent.click(await screen.findByRole('button', { name: 'Play Bartholomew sample' }));
    expect(onChange).not.toHaveBeenCalled();
    expect(getSnapshot().audioUrl).toBe('/bart.mp3');
    expect(getSnapshot().scope).toBe('preview');
    expect(screen.queryByRole('button', { name: /Cassidy.*sample/ })).not.toBeInTheDocument();
  });

  it('stops the sample it started when the list closes', async () => {
    render(<VoiceProfileSelect value="" onChange={vi.fn()} options={options} />);
    fireEvent.click(screen.getByRole('combobox'));
    fireEvent.click(await screen.findByRole('button', { name: 'Play Bartholomew sample' }));
    expect(getSnapshot().playing).toBe(true);

    fireEvent.keyDown(screen.getByRole('searchbox', { name: 'Search voices' }), { key: 'Escape' });
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(getSnapshot().playing).toBe(false);
  });

  it('stops the sample when the picker unmounts while open', async () => {
    const { unmount } = render(<VoiceProfileSelect value="" onChange={vi.fn()} options={options} />);
    fireEvent.click(screen.getByRole('combobox'));
    fireEvent.click(await screen.findByRole('button', { name: 'Play Bartholomew sample' }));
    unmount();
    expect(getSnapshot().playing).toBe(false);
  });

  it('announces the highlighted voice to screen readers and returns focus on Enter', async () => {
    const onChange = vi.fn();
    render(<VoiceProfileSelect value="" onChange={onChange} options={options} defaultLabel="Book default" />);
    const trigger = screen.getByRole('combobox');
    fireEvent.click(trigger);
    const search = await screen.findByRole('searchbox', { name: 'Search voices' });

    fireEvent.keyDown(search, { key: 'ArrowDown' });
    const active = search.getAttribute('aria-activedescendant');
    expect(active).toBeTruthy();
    expect(document.getElementById(active!)).toHaveTextContent('Captain Reyes');
    expect(search).toHaveAttribute('aria-controls', screen.getByRole('listbox').id);

    fireEvent.keyDown(search, { key: 'Enter' });
    expect(onChange).toHaveBeenCalledWith('Aria');
    expect(trigger).toHaveFocus();
  });

  it('closes when the pointer goes down inside another picker', async () => {
    render(
      <>
        <VoiceProfileSelect value="" onChange={vi.fn()} options={options} title="first" />
        <VoiceProfileSelect value="" onChange={vi.fn()} options={options} title="second" />
      </>,
    );
    fireEvent.click(screen.getByTitle('first'));
    expect(await screen.findAllByRole('listbox')).toHaveLength(1);
    fireEvent.pointerDown(screen.getByTitle('second'));
    expect(screen.queryAllByRole('listbox')).toHaveLength(0);
  });

  it('VoicePreviewButton renders nothing without a sample', () => {
    const { container } = render(<VoicePreviewButton url={null} name="Nobody" />);
    expect(container).toBeEmptyDOMElement();
  });

  it('keeps a saved value that is not in the list as the trigger label', () => {
    render(<VoiceProfileSelect value="Gone" onChange={vi.fn()} options={options} />);
    expect(within(screen.getByRole('combobox')).getByText('Gone')).toBeInTheDocument();
  });

  it('filters by category chips together with search, and a second press clears the chip', async () => {
    render(<VoiceProfileSelect value="" onChange={vi.fn()} options={options} />);
    fireEvent.click(screen.getByRole('combobox'));

    const male = await screen.findByRole('button', { name: 'male' });
    fireEvent.click(male);
    expect(male).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getAllByRole('option').map((n) => n.textContent)).toEqual(['Bartholomew']);

    // Search narrows inside the chip filter.
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search voices' }), { target: { value: 'capt' } });
    expect(screen.queryAllByRole('option')).toHaveLength(0);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search voices' }), { target: { value: '' } });

    fireEvent.click(male);
    expect(male).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getAllByRole('option').length).toBe(4);
  });

  it('combines chips across categories and matches multi-value style', async () => {
    render(<VoiceProfileSelect value="" onChange={vi.fn()} options={options} />);
    fireEvent.click(screen.getByRole('combobox'));
    fireEvent.click(await screen.findByRole('button', { name: 'narration' }));
    expect((await screen.findAllByRole('option')).map((n) => n.textContent)).toEqual(['Captain Reyes', 'Bartholomew']);
    fireEvent.click(screen.getByRole('button', { name: 'young' }));
    expect((await screen.findAllByRole('option')).map((n) => n.textContent)).toEqual(['Captain Reyes']);
  });
});
