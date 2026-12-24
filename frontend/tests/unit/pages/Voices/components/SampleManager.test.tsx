/**
 * Each sample row is found by its own name: the row carries a keyed test id and
 * its icon-only play and delete controls name the sample they act on.
 */
import { render, screen, fireEvent, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SampleManager } from '@/pages/Voices/components/SampleManager';
import type { SpeakerProfile } from '@/types';

const profile = {
    name: 'Narrator - Default',
    samples: ['one.wav', 'two.wav'],
    samples_detailed: [{ name: 'one.wav', is_new: false }, { name: 'two.wav', is_new: false }],
} as unknown as SpeakerProfile;

function renderManager(playingSample: string | null = null) {
    const handlePlaySample = vi.fn();
    const handleDeleteSample = vi.fn();
    render(
        <SampleManager
            profile={profile}
            isSamplesExpanded
            setIsSamplesExpanded={vi.fn()}
            isRebuildRequired={false}
            uploadFiles={vi.fn().mockResolvedValue(undefined)}
            playingSample={playingSample}
            handlePlaySample={handlePlaySample}
            handleDeleteSample={handleDeleteSample}
        />,
    );
    return { handlePlaySample, handleDeleteSample };
}

describe('SampleManager sample rows', () => {
    it('names each row control for its sample, so the right one is played or deleted', () => {
        const { handlePlaySample, handleDeleteSample } = renderManager();
        const second = screen.getByTestId('sample-row-two.wav');

        const playSecond = within(second).getByRole('button', { name: 'Play sample two.wav' });
        const deleteFirst = screen.getByRole('button', { name: 'Delete sample one.wav' });
        fireEvent.click(playSecond);
        fireEvent.click(deleteFirst);

        expect(handlePlaySample).toHaveBeenCalledWith('two.wav');
        expect(handleDeleteSample).toHaveBeenCalledWith('one.wav');
    });

    it('labels the playing sample as Pause', () => {
        renderManager('one.wav');
        expect(screen.getByRole('button', { name: 'Pause sample one.wav' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Play sample two.wav' })).toBeInTheDocument();
    });
});
