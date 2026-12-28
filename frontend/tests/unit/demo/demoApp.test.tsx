import React from 'react';
import { render, screen, waitFor, act, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { publishStudioSocketMessage } from '@/store/studioSocketBus';
import { resetStudioSocketBusForTests } from '@/store/studioSocketBus';
import { resetLiveEventAuditForTests } from '@/store/liveEventAuditStore';
import { createSampleServer } from '@/demo/sampleServer/server';
import type { DemoTimeline } from '@/demo/scenes/types';

// ---------------------------------------------------------------------------
// Mock useDemoTransport
// ---------------------------------------------------------------------------

const mockControls = {
  play: vi.fn(),
  pause: vi.fn(),
  restart: vi.fn(),
  setRate: vi.fn(),
  jumpToScene: vi.fn(),
  setLooping: vi.fn(),
};

let mockState = {
  playing: false,
  rate: 1,
  sceneIndex: 0,
  scene: {
    id: 'scene-a',
    title: 'Scene A',
    caption: 'First scene caption',
    durationMs: 3000,
    frames: [],
  },
  scenePositionMs: 0,
  looping: false,
};

vi.mock('@/demo/useDemoTransport', () => ({
  useDemoTransport: () => ({ state: mockState, controls: mockControls }),
}));

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const makeTimeline = (): DemoTimeline => ({
  scenes: [
    {
      id: 'scene-a',
      title: 'Scene A',
      caption: 'First scene caption',
      durationMs: 3000,
      frames: [],
    },
    {
      id: 'scene-b',
      title: 'Scene B',
      caption: 'Second scene caption',
      durationMs: 2000,
      frames: [],
    },
  ],
  totalMs: 5000,
});

// ---------------------------------------------------------------------------
// Imports (after mock registration)
// ---------------------------------------------------------------------------

// Dynamic imports so they pick up the vi.mock above
const { DemoStage } = await import('@/demo/DemoStage');
const { DemoApp } = await import('@/demo/DemoApp');

// ---------------------------------------------------------------------------
// Test 1 — DemoStage: renders title, caption, chips; chip click; play/pause
// ---------------------------------------------------------------------------

describe('DemoStage', () => {
  beforeEach(() => {
    mockControls.play.mockClear();
    mockControls.pause.mockClear();
    mockControls.jumpToScene.mockClear();
    mockControls.setRate.mockClear();
    mockState = {
      playing: false,
      rate: 1,
      sceneIndex: 0,
      scene: {
        id: 'scene-a',
        title: 'Scene A',
        caption: 'First scene caption',
        durationMs: 3000,
        frames: [],
      },
      scenePositionMs: 500,
      looping: false,
    };
  });

  it('clicking a chip calls jumpToScene with its index', () => {
    render(
      <DemoStage timeline={makeTimeline()} title="My Stage">
        <div>content</div>
      </DemoStage>,
    );
    fireEvent.click(screen.getByRole('button', { name: /Jump to scene: Scene B/i }));
    expect(mockControls.jumpToScene).toHaveBeenCalledWith(1);
  });

  it('Play button calls controls.play', () => {
    render(
      <DemoStage timeline={makeTimeline()} title="My Stage">
        <div>content</div>
      </DemoStage>,
    );
    fireEvent.click(screen.getByRole('button', { name: /play/i }));
    expect(mockControls.play).toHaveBeenCalled();
  });

  it('Pause button calls controls.pause when playing', () => {
    mockState = { ...mockState, playing: true };
    render(
      <DemoStage timeline={makeTimeline()} title="My Stage">
        <div>content</div>
      </DemoStage>,
    );
    fireEvent.click(screen.getByRole('button', { name: /pause/i }));
    expect(mockControls.pause).toHaveBeenCalled();
  });

  it('showTransport={false} renders the content and no transport bar', () => {
    render(
      <DemoStage timeline={makeTimeline()} title="My Stage" showTransport={false}>
        <div>content</div>
      </DemoStage>,
    );
    expect(screen.getByText('content')).toBeInTheDocument();
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /play|pause|restart/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Jump to scene/i })).not.toBeInTheDocument();
    expect(screen.queryByText('First scene caption')).not.toBeInTheDocument();
  });
});

describe('DemoApp toast', () => {
  it('says an action is switched off', async () => {
    window.location.hash = '#/stages';
    render(<DemoApp server={createSampleServer()} />);
    act(() => { window.dispatchEvent(new CustomEvent('demo-blocked-action')); });
    expect(await screen.findByText('This is a demo, so that is switched off.')).toBeInTheDocument();
  });
});

describe('liveOutputStage bus wiring', () => {
  beforeEach(() => {
    act(() => {
      resetStudioSocketBusForTests();
      resetLiveEventAuditForTests();
    });
    window.location.hash = '#/';
  });

  it('renders LiveOutputTable rows when segment frames are published', async () => {
    window.location.hash = '#/stage/live-output';
    render(<DemoApp server={createSampleServer()} />);

    // Wait for the All filter button (LiveOutputTable toolbar) to appear
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /all/i })).toBeInTheDocument();
    });

    // Publish two segment frames via the bus
    act(() => {
      publishStudioSocketMessage({
        type: 'studio_event',
        version: 1,
        topic: 'segments.progress',
        eventKind: 'segment_progress',
        ids: { jobId: 'job-demo-1', segmentId: 'seg-1' },
        payload: { status: 'running', progress: 0.25, segmentIndex: 0, segmentCount: 4 },
      });
      publishStudioSocketMessage({
        type: 'studio_event',
        version: 1,
        topic: 'segments.progress',
        eventKind: 'segment_progress',
        ids: { jobId: 'job-demo-1', segmentId: 'seg-2' },
        payload: { status: 'running', progress: 0.5, segmentIndex: 1, segmentCount: 4 },
      });
    });

    // Both rows should appear (topic column)
    await waitFor(() => {
      const topicCells = screen.getAllByText('segments.progress');
      expect(topicCells.length).toBeGreaterThanOrEqual(2);
    });

    // Group column should show 1/4 for first frame
    await waitFor(() => {
      expect(screen.getByText('1/4')).toBeInTheDocument();
    });
  });
});
