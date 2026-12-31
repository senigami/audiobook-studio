/**
 * useMicRecorder.test.tsx — task 008 (voice-card-consolidation, P7)
 *
 * jsdom has no real MediaRecorder/getUserMedia, so this file installs the
 * fakes from `tests/helpers/mediaRecorderMocks.ts` before each test.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { useMicRecorder } from '@/hooks/useMicRecorder';
import { installMediaRecorderMocks } from '../../helpers/mediaRecorderMocks';

describe('useMicRecorder', () => {
    beforeEach(() => {
        installMediaRecorderMocks();
    });

    it('transitions recording -> captured with a non-empty Blob on stop()', async () => {
        const { result } = renderHook(() => useMicRecorder());

        await act(async () => {
            await result.current.start();
        });
        expect(result.current.state).toBe('recording');

        act(() => {
            result.current.stop();
        });

        await waitFor(() => expect(result.current.state).toBe('captured'));
        expect(result.current.blob).not.toBeNull();
        expect(result.current.blob!.size).toBeGreaterThan(0);
    });

    it('releases the mic when the component unmounts while the permission prompt is open', async () => {
        let resolveStream: (s: MediaStream) => void = () => undefined;
        const track = { stop: vi.fn() };
        const stream = { getTracks: () => [track] } as unknown as MediaStream;
        (navigator.mediaDevices as any).getUserMedia = vi.fn(
            () => new Promise<MediaStream>(resolve => { resolveStream = resolve; })
        );
        const { result, unmount } = renderHook(() => useMicRecorder());

        let started: Promise<void> = Promise.resolve();
        act(() => { started = result.current.start(); });
        unmount();
        await act(async () => {
            resolveStream(stream);
            await started;
        });

        expect(track.stop).toHaveBeenCalled();
    });

    it('releases the mic and returns to idle when MediaRecorder cannot start', async () => {
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const track = { stop: vi.fn() };
        (navigator.mediaDevices as any).getUserMedia = vi.fn(async () => ({ getTracks: () => [track] }));
        (window as any).MediaRecorder = class { constructor() { throw new Error('unsupported'); } };
        const { result } = renderHook(() => useMicRecorder());

        await act(async () => { await result.current.start(); });

        expect(result.current.state).toBe('idle');
        expect(track.stop).toHaveBeenCalled();
        errorSpy.mockRestore();
    });

    it('sets permission-denied when getUserMedia rejects', async () => {
        installMediaRecorderMocks({ denyPermission: true });
        const { result } = renderHook(() => useMicRecorder());

        await act(async () => {
            await result.current.start();
        });

        expect(result.current.state).toBe('permission-denied');
        expect(result.current.blob).toBeNull();
    });

    it('reset() discards the captured blob and returns to idle', async () => {
        const { result } = renderHook(() => useMicRecorder());

        await act(async () => {
            await result.current.start();
        });
        act(() => {
            result.current.stop();
        });
        await waitFor(() => expect(result.current.state).toBe('captured'));

        act(() => {
            result.current.reset();
        });

        expect(result.current.state).toBe('idle');
        expect(result.current.blob).toBeNull();
    });

    it('reports a real, non-fabricated level reading from the analyser while recording', async () => {
        vi.useFakeTimers();
        try {
            const { result } = renderHook(() => useMicRecorder());
            await act(async () => {
                await result.current.start();
            });

            act(() => {
                vi.advanceTimersByTime(300);
            });

            // With currentLevel default of 0.5 (well above silence), the dB
            // reading should be above the -60 floor.
            expect(result.current.levelDb).toBeGreaterThan(-60);
        } finally {
            vi.useRealTimers();
        }
    });
});
