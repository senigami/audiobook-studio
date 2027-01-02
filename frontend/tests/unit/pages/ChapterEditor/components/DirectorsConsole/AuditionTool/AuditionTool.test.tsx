import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

import { AuditionTool } from '@/pages/ChapterEditor/components/DirectorsConsole/AuditionTool';
import { api } from '@/api';
import { getSnapshot as getPlayerBusState, resetPlayerBusForTests } from '@/store/playerBus';

vi.mock('@/api', () => ({
  api: {
    fetchScriptView: vi.fn(),
    auditionLine: vi.fn(),
    getProcessingQueue: vi.fn(),
    saveScriptAssignments: vi.fn(),
  },
}));

vi.mock('@/pages/Book/BookDataContext', () => ({
  useBookDataContext: () => ({
    speakerProfiles: [
      { name: 'Aria', engine: 'localvox' }, { name: 'Bram', engine: 'localvox' }, { name: 'Cleo', engine: 'localvox' },
      { name: 'Dara', engine: 'localvox' }, { name: 'Eli', engine: 'localvox' }, { name: 'Sky', engine: 'skyvox' },
    ],
    engines: [{ engine_id: 'localvox', cloud: false }, { engine_id: 'skyvox', cloud: true }],
  }),
}));

const span = (id: string, text: string, extra: Record<string, unknown> = {}) => ({
  id, text, order_index: 0, sanitized_text: text, character_id: null, speaker_profile_name: null, status: 'unprocessed',
  audio_file_path: null, audio_generated_at: null, char_count: text.length, sanitized_char_count: text.length, ...extra,
});

const script = {
  chapter_id: 'c1', base_revision_id: 'rev-1', paragraphs: [], render_batches: [], audio_groups: [],
  spans: [
    span('s1', 'It was a dark night.'),
    span('s2', '[door slams]', { performance_data: { kind: 'stage_direction' } }),
    span('s3', 'Who goes there?', { character_id: 'hero' }),
  ],
};

const take = (voice: string, n: number, cloud = false) => ({
  voice, job_id: `abtest-0000000${n}`, audio_url: `/out/voice-ab-test/abtest-0000000${n}/render.mp3`, cloud,
});

const Body = AuditionTool.component;
const open = async () => {
  render(
    <MemoryRouter initialEntries={['/book/b1/chapter/c1']}>
      <Routes><Route path="/book/:bookId/chapter/:chapterId" element={<Body />} /></Routes>
    </MemoryRouter>,
  );
  await act(async () => { await vi.advanceTimersByTimeAsync(0); });
};
const click = async (element: HTMLElement) => {
  fireEvent.click(element);
  await act(async () => { await vi.advanceTimersByTimeAsync(0); });
};
const pickLineAndVoices = async (voices: string[]) => {
  await click(screen.getByRole('button', { name: /Who goes there\?/ }));
  for (const voice of voices) await click(screen.getByRole('checkbox', { name: new RegExp(voice) }));
};

describe('Audition tool', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    vi.mocked(api.fetchScriptView).mockResolvedValue(script as never);
    vi.mocked(api.getProcessingQueue).mockResolvedValue([]);
  });
  afterEach(() => {
    resetPlayerBusForTests();
    vi.useRealTimers();
  });

  it('lists the spoken lines and leaves stage directions out', async () => {
    await open();

    expect(screen.getByRole('button', { name: /It was a dark night\./ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Who goes there\?/ })).toBeTruthy();
    expect(screen.queryByText('[door slams]')).toBeNull();
  });

  it('needs a line and at least two voices, and takes four at most', async () => {
    await open();
    const start = () => screen.getByRole('button', { name: /^Audition/ });
    expect(start()).toBeDisabled();

    await pickLineAndVoices(['Aria']);
    expect(start()).toBeDisabled();
    await click(screen.getByRole('checkbox', { name: /Bram/ }));
    expect(start()).toBeEnabled();
    expect(start()).toHaveTextContent('Audition line 2');

    await click(screen.getByRole('checkbox', { name: /Cleo/ }));
    await click(screen.getByRole('checkbox', { name: /Dara/ }));
    expect(screen.getByRole('checkbox', { name: /Eli/ })).toBeDisabled();
  });

  it('compares one line in three voices and gives the line the winner', async () => {
    vi.mocked(api.auditionLine).mockResolvedValue({ status: 'ok', results: [take('Aria', 1), take('Bram', 2), take('Cleo', 3)] });
    vi.mocked(api.saveScriptAssignments).mockResolvedValue(script as never);
    await open();
    await pickLineAndVoices(['Aria', 'Bram', 'Cleo']);

    await click(screen.getByRole('button', { name: 'Audition line 2' }));

    expect(api.auditionLine).toHaveBeenCalledWith('Who goes there?', ['Aria', 'Bram', 'Cleo'], false);
    const takes = screen.getByRole('region', { name: 'Takes' });
    expect(within(takes).getAllByText('Rendering...')).toHaveLength(3);
    expect(within(takes).queryByRole('button', { name: 'Play Bram' })).toBeNull();

    vi.mocked(api.getProcessingQueue).mockResolvedValue([
      { id: 'abtest-00000001', status: 'done' }, { id: 'abtest-00000002', status: 'done' }, { id: 'abtest-00000003', status: 'running' },
    ]);
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    expect(within(takes).getAllByText('Ready')).toHaveLength(2);
    expect(within(takes).getAllByText('Rendering...')).toHaveLength(1);

    await click(within(takes).getByRole('button', { name: 'Play Bram' }));
    expect(getPlayerBusState().audioUrl).toBe('/out/voice-ab-test/abtest-00000002/render.mp3');
    expect(getPlayerBusState().scope).toBe('preview');

    await click(within(takes).getByRole('button', { name: 'Use Bram for this line' }));
    expect(api.saveScriptAssignments).toHaveBeenCalledWith('c1', {
      assignments: [{ span_ids: ['s3'], character_id: 'hero', speaker_profile_name: 'Bram' }],
      base_revision_id: 'rev-1',
    });
    expect(screen.getByText(/Line 2 now uses Bram/)).toBeTruthy();
  });

  it('drops the takes when another line is picked, so Use cannot land on a line that was not heard', async () => {
    vi.mocked(api.auditionLine).mockResolvedValue({ status: 'ok', results: [take('Aria', 1), take('Bram', 2)] });
    await open();
    await pickLineAndVoices(['Aria', 'Bram']);
    await click(screen.getByRole('button', { name: 'Audition line 2' }));
    vi.mocked(api.getProcessingQueue).mockResolvedValue([
      { id: 'abtest-00000001', status: 'done' }, { id: 'abtest-00000002', status: 'done' },
    ]);
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    expect(screen.getByRole('button', { name: 'Use Bram for this line' })).toBeTruthy();

    await click(screen.getByRole('button', { name: /It was a dark night\./ }));

    expect(screen.queryByRole('region', { name: 'Takes' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Use Bram for this line' })).toBeNull();
  });

  it('marks a voice that failed and offers no Play for it', async () => {
    vi.mocked(api.auditionLine).mockResolvedValue({ status: 'ok', results: [take('Aria', 1), take('Bram', 2)] });
    await open();
    await pickLineAndVoices(['Aria', 'Bram']);
    await click(screen.getByRole('button', { name: 'Audition line 2' }));

    vi.mocked(api.getProcessingQueue).mockResolvedValue([
      { id: 'abtest-00000001', status: 'failed' }, { id: 'abtest-00000002', status: 'done' },
    ]);
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });

    expect(screen.getByText('Did not render')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Play Aria' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Play Bram' })).toBeTruthy();
  });

  it('asks before a cloud voice is sent, and sends only after a yes', async () => {
    vi.mocked(api.auditionLine)
      .mockResolvedValueOnce({ status: 'confirm_cloud', cloud_voices: ['Sky'], message: 'cloud' })
      .mockResolvedValueOnce({ status: 'ok', results: [take('Aria', 1), take('Sky', 2, true)] });
    await open();
    await pickLineAndVoices(['Aria', 'Sky']);
    expect(within(screen.getByRole('checkbox', { name: /Sky/ }).closest('label')!).getByText('Cloud')).toBeTruthy();

    await click(screen.getByRole('button', { name: 'Audition line 2' }));

    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('Sky uses a cloud engine');
    expect(dialog).toHaveTextContent('may charge');
    expect(api.auditionLine).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('region', { name: 'Takes' })).toBeNull();

    await click(within(dialog).getByRole('button', { name: 'Send and audition' }));
    expect(api.auditionLine).toHaveBeenLastCalledWith('Who goes there?', ['Aria', 'Sky'], true);
    expect(screen.getByRole('region', { name: 'Takes' })).toBeTruthy();
  });

  it('sends nothing when the cloud question is cancelled', async () => {
    vi.mocked(api.auditionLine).mockResolvedValueOnce({ status: 'confirm_cloud', cloud_voices: ['Sky'], message: 'cloud' });
    await open();
    await pickLineAndVoices(['Aria', 'Sky']);
    await click(screen.getByRole('button', { name: 'Audition line 2' }));

    await click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));

    expect(api.auditionLine).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('region', { name: 'Takes' })).toBeNull();
  });

  it('is a real tool, listed for everyone under Tools', () => {
    expect(AuditionTool).toMatchObject({ id: 'audition', label: 'Audition', group: 'tool', demoPlaceholder: false });
  });

  it('says why when the audition cannot start', async () => {
    vi.mocked(api.auditionLine).mockRejectedValue(new Error('Bram is not ready to render yet.'));
    await open();
    await pickLineAndVoices(['Aria', 'Bram']);

    await click(screen.getByRole('button', { name: 'Audition line 2' }));

    expect(screen.getByRole('status')).toHaveTextContent('Bram is not ready to render yet.');
  });

  const heldAnswer = () => {
    let answer!: (value: Awaited<ReturnType<typeof api.auditionLine>>) => void;
    vi.mocked(api.auditionLine).mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
    return (value: Awaited<ReturnType<typeof api.auditionLine>>) => act(async () => { answer(value); });
  };

  it('never shows a late answer under the line picked since', async () => {
    const answer = heldAnswer();
    await open();
    await pickLineAndVoices(['Aria', 'Bram']);
    await click(screen.getByRole('button', { name: 'Audition line 2' }));

    await click(screen.getByRole('button', { name: /It was a dark night\./ }));
    await answer({ status: 'ok', results: [take('Aria', 1), take('Bram', 2)] });

    expect(screen.queryByRole('region', { name: 'Takes' })).toBeNull();
  });

  it('sends the cloud audition it asked about, not what is chosen by then', async () => {
    const answer = heldAnswer();
    await open();
    await pickLineAndVoices(['Aria', 'Sky']);
    await click(screen.getByRole('button', { name: 'Audition line 2' }));

    await click(screen.getByRole('checkbox', { name: /Bram/ }));
    await answer({ status: 'confirm_cloud', cloud_voices: ['Sky'], message: 'cloud' });
    vi.mocked(api.auditionLine).mockResolvedValue({ status: 'ok', results: [take('Aria', 1), take('Sky', 2, true)] });
    await click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Send and audition' }));

    expect(api.auditionLine).toHaveBeenLastCalledWith('Who goes there?', ['Aria', 'Sky'], true);
  });
});
