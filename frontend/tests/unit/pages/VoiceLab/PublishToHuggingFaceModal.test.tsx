import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Flush the microtask queue so a resolved promise's .then handlers (and the
// resulting state update) run, without relying on findBy's internal
// setTimeout-based polling -- which never fires under fake timers unless
// explicitly advanced (R4: no real sleeps, fake timers only).
const flush = async () => {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
};
import { PublishToHuggingFaceModal } from '@/pages/VoiceLab/components/PublishToHuggingFaceModal';

vi.mock('@/api', () => ({
  api: {
    previewHfUpload: vi.fn(),
    uploadHfVoice: vi.fn(),
  },
}));

import { api } from '@/api';

const PREVIEW = {
  version: 1,
  status: 'ready',
  repo_id: 'someone/gravel-road',
  visibility: 'new',
  files: ['README.md', 'samples/preview.mp3', 'voice.json'],
  sample_included: true,
  preview_id: 'seen-1',
};
const GENERATING = { status: 'generating', job_id: 'test-abc', message: 'No sample exists yet -- generating one now.' };

const renderOpen = (props: Partial<React.ComponentProps<typeof PublishToHuggingFaceModal>> = {}) =>
  render(<PublishToHuggingFaceModal isOpen voiceId="v1" voiceName="Gravel Road" onClose={vi.fn()} {...props} />);

const continueToReview = async () => {
  const repo = screen.getByLabelText('Hugging Face repo');
  const next = screen.getByRole('button', { name: 'Continue' });
  fireEvent.change(repo, { target: { value: 'someone/gravel-road' } });
  fireEvent.click(next);
  await flush();
};

describe('PublishToHuggingFaceModal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (api.previewHfUpload as any).mockResolvedValue(PREVIEW);
  });

  it('names the destination, visibility and files, and uploads nothing until Publish', async () => {
    renderOpen();
    await continueToReview();

    expect(screen.getByText('huggingface.co/someone/gravel-road')).toBeInTheDocument();
    expect(screen.getByText('New repo. You choose who can see it.')).toBeInTheDocument();
    for (const file of PREVIEW.files) expect(screen.getByText(file)).toBeInTheDocument();
    expect(screen.getByText(/One voice sample is included\. Your source recordings are not uploaded\./)).toBeInTheDocument();
    expect(api.uploadHfVoice).not.toHaveBeenCalled();
  });

  it('Cancel at the confirmation closes without uploading', async () => {
    const onClose = vi.fn();
    renderOpen({ onClose });
    await continueToReview();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(api.uploadHfVoice).not.toHaveBeenCalled();
  });

  it('publishes with the consent flag and hands back the updated details', async () => {
    const metadata = { id: 'v1', name: 'Gravel Road', is_untagged: false };
    (api.uploadHfVoice as any).mockResolvedValue({
      status: 'ok', hub_id: 'someone/gravel-road', commit_id: 'abc123', provenance_saved: true, metadata,
    });
    const onPublished = vi.fn();
    renderOpen({ onPublished });
    await continueToReview();

    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
    await flush();

    expect(api.uploadHfVoice).toHaveBeenCalledWith({ voiceId: 'v1', hubId: 'someone/gravel-road', consent: true, previewId: 'seen-1', isPrivate: true });
    expect(screen.getByText('Published')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /huggingface\.co\/someone\/gravel-road/i }))
      .toHaveAttribute('href', 'https://huggingface.co/someone/gravel-road');
    expect(screen.getByText(/commit abc123/i)).toBeInTheDocument();
    expect(onPublished).toHaveBeenCalledWith(metadata);
  });

  it('surfaces a refusal verbatim (e.g. no token configured)', async () => {
    (api.previewHfUpload as any).mockRejectedValue(
      new Error('No Hugging Face access token is configured. Add one in Settings to publish voices.')
    );
    renderOpen();
    await continueToReview();

    expect(screen.getByText('No Hugging Face access token is configured. Add one in Settings to publish voices.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Publish' })).toBeNull();
  });

  it('Continue is disabled until a repo id is entered', () => {
    renderOpen();

    const button = screen.getByRole('button', { name: 'Continue' });
    expect(button).toBeDisabled();

    fireEvent.change(screen.getByLabelText('Hugging Face repo'), { target: { value: 'someone/gravel-road' } });
    expect(button).not.toBeDisabled();
  });

  it('a new repo is private unless Public is chosen', async () => {
    (api.uploadHfVoice as any).mockResolvedValue({ status: 'ok', hub_id: 'someone/gravel-road', commit_id: 'a', provenance_saved: true });
    renderOpen();
    await continueToReview();

    const publishButton = screen.getByRole('button', { name: 'Publish' });
    const publicChoice = screen.getByRole('radio', { name: /Public/ });
    expect(screen.getByRole('radio', { name: /Private/ })).toBeChecked();
    fireEvent.click(publicChoice);
    fireEvent.click(publishButton);
    await flush();

    expect(api.uploadHfVoice).toHaveBeenCalledWith(expect.objectContaining({ isPrivate: false }));
  });

  it('offers no visibility choice for a repo that already exists', async () => {
    (api.previewHfUpload as any).mockResolvedValue({ ...PREVIEW, visibility: 'public' });
    renderOpen();
    await continueToReview();

    expect(screen.queryByRole('radio')).toBeNull();
  });

  it('shows the new preview and says why when the files changed before Publish', async () => {
    const message = 'The voice or the repo changed since you reviewed it. Check what will be sent again.';
    (api.previewHfUpload as any)
      .mockResolvedValueOnce(PREVIEW)
      .mockResolvedValueOnce({ ...PREVIEW, files: [...PREVIEW.files, 'icon.png'], preview_id: 'seen-2' });
    (api.uploadHfVoice as any).mockRejectedValueOnce(Object.assign(new Error(message), { status: 409 }))
      .mockResolvedValueOnce({ status: 'ok', hub_id: 'someone/gravel-road', commit_id: 'a', provenance_saved: true });
    renderOpen();
    await continueToReview();

    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
    await flush();
    await flush();

    expect(screen.getByRole('alert')).toHaveTextContent(message);
    expect(screen.getByText('icon.png')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
    await flush();
    expect(api.uploadHfVoice).toHaveBeenLastCalledWith(expect.objectContaining({ previewId: 'seen-2' }));
  });

  describe('sample generation (owner requirement: never publish an empty sample)', () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('retries the check until the sample is ready, then still waits for confirmation', async () => {
      (api.previewHfUpload as any).mockResolvedValueOnce(GENERATING).mockResolvedValueOnce(PREVIEW);
      renderOpen();
      await continueToReview();

      expect(screen.getByText('Generating sample…')).toBeInTheDocument();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(4000);
      });

      expect(api.previewHfUpload).toHaveBeenCalledTimes(2);
      expect(screen.getByRole('button', { name: 'Publish' })).toBeInTheDocument();
      expect(api.uploadHfVoice).not.toHaveBeenCalled();
    });

    it('stops retrying and shows an error after the max attempts, never looping forever', async () => {
      (api.previewHfUpload as any).mockResolvedValue(GENERATING);
      renderOpen();
      await continueToReview();

      // Drain every scheduled retry (bounded at GENERATING_MAX_ATTEMPTS=20).
      for (let i = 0; i < 20; i++) {
        await act(async () => {
          await vi.advanceTimersByTimeAsync(4000);
        });
      }

      expect(screen.getByText(/taking longer than expected/i)).toBeInTheDocument();
      expect(api.previewHfUpload).toHaveBeenCalledTimes(20);
    });

    it('closing during generation stops the auto-retry loop', async () => {
      (api.previewHfUpload as any).mockResolvedValue(GENERATING);
      const view = renderOpen();
      await continueToReview();

      view.rerender(<PublishToHuggingFaceModal isOpen={false} voiceId="v1" voiceName="Gravel Road" onClose={vi.fn()} />);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(20000);
      });

      expect(api.previewHfUpload).toHaveBeenCalledTimes(1);
    });
  });
});
