import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { InterruptedJobsPrompt } from '@/app/InterruptedJobsPrompt';
import { api } from '@/api';
import { setStudioSocketConnected } from '@/store/studioSocketBus';
import type { InterruptedJob } from '@/types';

const answerOf = (jobs: InterruptedJob[] = [], ready = true) => ({ jobs, ready });
const job = (over: Partial<InterruptedJob> = {}): InterruptedJob => ({
  id: 'j1', kind: 'synthesis', title: 'Salt and Iron', project_id: 'p1', chapter_id: 'c1',
  interrupted_status: 'running', percent_complete: 40, ...over,
});

describe('InterruptedJobsPrompt', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('shows nothing when no job is held', async () => {
    const load = vi.spyOn(api, 'getInterruptedJobs').mockResolvedValue(answerOf());
    const { container } = render(<InterruptedJobsPrompt />);
    await waitFor(() => expect(load).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it('shows nothing when the list cannot be read', async () => {
    const load = vi.spyOn(api, 'getInterruptedJobs').mockRejectedValue(new Error('offline'));
    const { container } = render(<InterruptedJobsPrompt />);
    await waitFor(() => expect(load).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it('lists each held job with its recorded progress, and no figure when there is none', async () => {
    vi.spyOn(api, 'getInterruptedJobs').mockResolvedValue(answerOf([
      job(),
      job({ id: 'j2', kind: 'sample_build', title: 'Narrator sample', percent_complete: null }),
    ]));
    render(<InterruptedJobsPrompt />);

    const dialog = await screen.findByRole('dialog', { name: 'Pick up where you left off?' });
    expect(within(dialog).getByText(/2 jobs were still going/)).toBeInTheDocument();
    const rows = within(dialog).getAllByRole('listitem');
    expect(rows[0]).toHaveTextContent('Salt and Iron');
    expect(rows[0]).toHaveTextContent('Render, 40% done');
    expect(rows[1]).toHaveTextContent('Narrator sample');
    expect(rows[1]).toHaveTextContent(/Voice sample$/);
  });

  it.each(['resume', 'discard'] as const)('sends %s and closes', async (action) => {
    vi.spyOn(api, 'getInterruptedJobs').mockResolvedValue(answerOf([job()]));
    const answer = vi.spyOn(api, 'answerInterruptedJobs').mockResolvedValue({ job_ids: ['j1'] });
    render(<InterruptedJobsPrompt />);

    fireEvent.click(await screen.findByRole('button', { name: action === 'resume' ? 'Resume' : 'Discard' }));

    expect(answer).toHaveBeenCalledWith(action);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('stays open and says so when the answer does not go through', async () => {
    vi.spyOn(api, 'getInterruptedJobs').mockResolvedValue(answerOf([job()]));
    vi.spyOn(api, 'answerInterruptedJobs').mockRejectedValue(new Error('500'));
    render(<InterruptedJobsPrompt />);

    fireEvent.click(await screen.findByRole('button', { name: 'Resume' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('That didn’t go through. Try again.');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Resume' })).toBeEnabled();
  });

  it('asks again when the connection comes back, so a tab open across a restart still gets the question', async () => {
    const load = vi.spyOn(api, 'getInterruptedJobs').mockResolvedValueOnce(answerOf()).mockResolvedValue(answerOf([job()]));
    act(() => setStudioSocketConnected(true));
    render(<InterruptedJobsPrompt />);
    await waitFor(() => expect(load).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('dialog')).toBeNull();

    act(() => setStudioSocketConnected(false));
    expect(load).toHaveBeenCalledTimes(1);
    act(() => setStudioSocketConnected(true));

    expect(await screen.findByRole('dialog', { name: 'Pick up where you left off?' })).toBeInTheDocument();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('opens again if the browser closes it before an answer is given', async () => {
    vi.spyOn(api, 'getInterruptedJobs').mockResolvedValue(answerOf([job()]));
    render(<InterruptedJobsPrompt />);
    const dialog = await screen.findByRole('dialog') as HTMLDialogElement;

    // What a forced close leaves behind: the dialog shut, then its close event.
    dialog.removeAttribute('open');
    fireEvent(dialog, new Event('close'));

    await waitFor(() => expect(dialog.open).toBe(true));
  });

  it('asks again every couple of seconds until the server is ready', async () => {
    vi.useFakeTimers();
    try {
      const load = vi.spyOn(api, 'getInterruptedJobs')
        .mockResolvedValueOnce(answerOf([], false))
        .mockResolvedValue(answerOf([job()]));
      render(<InterruptedJobsPrompt />);
      await act(() => vi.advanceTimersByTimeAsync(0));
      expect(screen.queryByRole('dialog')).toBeNull();

      await act(() => vi.advanceTimersByTimeAsync(2000));
      expect(screen.getByRole('dialog', { name: 'Pick up where you left off?' })).toBeInTheDocument();

      await act(() => vi.advanceTimersByTimeAsync(10000));
      expect(load).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('ignores a list that arrives after the jobs were answered', async () => {
    vi.useFakeTimers();
    try {
      let late: (value: ReturnType<typeof answerOf>) => void = () => {};
      vi.spyOn(api, 'getInterruptedJobs')
        .mockResolvedValueOnce(answerOf([job()], false))
        .mockImplementation(() => new Promise((resolve) => { late = resolve; }));
      vi.spyOn(api, 'answerInterruptedJobs').mockResolvedValue({ job_ids: ['j1'] });
      render(<InterruptedJobsPrompt />);
      await act(() => vi.advanceTimersByTimeAsync(2000));

      await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Resume' })); });
      await act(async () => { late(answerOf([job()])); });

      expect(screen.queryByRole('dialog')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('ignores a list asked for while the answer was still being sent', async () => {
    let late: (value: ReturnType<typeof answerOf>) => void = () => {};
    let sent: (value: { job_ids: string[] }) => void = () => {};
    vi.spyOn(api, 'getInterruptedJobs')
      .mockResolvedValueOnce(answerOf([job()]))
      .mockImplementation(() => new Promise((resolve) => { late = resolve; }));
    vi.spyOn(api, 'answerInterruptedJobs').mockImplementation(() => new Promise((resolve) => { sent = resolve; }));
    act(() => setStudioSocketConnected(true));
    render(<InterruptedJobsPrompt />);
    fireEvent.click(await screen.findByRole('button', { name: 'Resume' }));

    act(() => setStudioSocketConnected(false));
    act(() => setStudioSocketConnected(true));
    await act(async () => { sent({ job_ids: ['j1'] }); });
    await act(async () => { late(answerOf([job()])); });

    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('asks less and less often while the request fails, never more than 30 seconds apart', async () => {
    vi.useFakeTimers();
    try {
      const load = vi.spyOn(api, 'getInterruptedJobs').mockRejectedValue(new Error('offline'));
      render(<InterruptedJobsPrompt />);
      await act(() => vi.advanceTimersByTimeAsync(0));

      // The gap before each further request: 2, 4, 8, 16, then 30 seconds.
      for (const [index, gap] of [2000, 4000, 8000, 16000, 30000, 30000].entries()) {
        await act(() => vi.advanceTimersByTimeAsync(gap - 1));
        expect(load).toHaveBeenCalledTimes(index + 1);
        await act(() => vi.advanceTimersByTimeAsync(1));
        expect(load).toHaveBeenCalledTimes(index + 2);
      }
    } finally {
      vi.useRealTimers();
    }
  });
});
