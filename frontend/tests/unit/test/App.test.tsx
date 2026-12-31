import { render, screen, waitFor, fireEvent, act, within } from '@testing-library/react'
import App from '@/app/App'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { vi, describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from 'vitest'
import { useEffect } from 'react'
import { publishStudioSocketMessage } from '@/store/studioSocketBus'
import { resetLiveEventAuditForTests } from '@/store/liveEventAuditStore'
import { setDevModeEnabled } from '@/utils/devMode'
import { progressNow, resetProgressClockForTests } from '@/components/progress/progressClock'
import { MotionGlobalConfig } from 'framer-motion'

// #470: these tests used to wait on real time. Every route App lazy-loads
// suspended on first render; React reveals a Suspense boundary no sooner than
// 300 ms of real time after its fallback showed (its fallback throttle runs on
// the setTimeout captured when react-dom loaded, so fake timers cannot reach
// it), and the route's whole module graph loaded inside the test body. Alone
// that is 0.3 to 0.8 s a test; under the pre-push full run it went past the
// 5 s test timeout. So: start each lazy import when App defines it, finish
// them all at module load (collection has no test timeout), and hand React an
// already-settled thenable so a route renders on its first commit.
const routeModules = vi.hoisted(() => [] as Promise<unknown>[])
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react')>()
  const lazy: typeof actual.lazy = (factory) => {
    let settled: { value: Awaited<ReturnType<typeof factory>> } | null = null
    const loading = factory().then((value) => {
      settled = { value }
      return value
    })
    routeModules.push(loading)
    return actual.lazy(() => (settled
      ? ({ then: (resolve: (value: unknown) => void) => resolve(settled!.value) } as unknown as ReturnType<typeof factory>)
      : loading))
  }
  return { ...actual, default: { ...actual, lazy }, lazy }
})
await Promise.all(routeModules)

let wsConnected = true;
let activeConnections = 0;
const mockUseWebSocket = vi.fn(() => {
  useEffect(() => {
    activeConnections++;
    return () => {
      activeConnections--;
    };
  }, []);
  return {
    connected: wsConnected,
    sendMessage: vi.fn()
  };
});

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location-probe">{`${location.pathname}${location.search}`}</div>;
}

vi.mock('@/hooks/useWebSocket', () => ({
  useWebSocket: () => mockUseWebSocket()
}));

describe('App', () => {
  // Route transitions run on animation frames (real time); framer-motion's
  // test switch completes them at once.
  beforeAll(() => {
    MotionGlobalConfig.skipAnimations = true
  })
  afterAll(() => {
    MotionGlobalConfig.skipAnimations = false
  })

  afterEach(() => {
    // Ensure fake timers are always restored to avoid cross-test leakage
    vi.useRealTimers()
  })

  beforeEach(() => {
    localStorage.clear()
    mockUseWebSocket.mockClear();
    activeConnections = 0;
    act(() => {
      resetLiveEventAuditForTests();
    });
    global.fetch = vi.fn((url) => {
      if (url === '/api/home') {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({
            projects: [],
            speaker_profiles: [
              { name: 'v1', speed: 1.0, wav_count: 1, is_default: true, preview_url: null },
              { name: 'v2', speed: 1.2, wav_count: 2, is_default: false, preview_url: null }
            ],
            paused: false
          })
        })
      }
      if (url === '/api/jobs') {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve([])
        })
      }
      if (url === '/api/processing_queue') {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve([])
        })
      }
      if (url === '/api/projects') {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve([])
        })
      }
      if (url === '/api/projects/p1') {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ id: 'p1', name: 'Project 1', series: null, author: null, speaker_profile_name: null })
        })
      }
      if (url === '/api/projects/p1/chapters') {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve([
            { id: 'c1', project_id: 'p1', title: 'Chapter 1', sort_order: 0, audio_status: 'done', predicted_audio_length: 0, char_count: 0, word_count: 0 }
          ])
        })
      }
      if (url === '/api/projects/p1/audiobooks') {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve([])
        })
      }
      if (url === '/api/chapters/c1') {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ id: 'c1', project_id: 'p1', title: 'Chapter 1', sort_order: 0, audio_status: 'done' })
        })
      }
      if (url === '/api/chapters/c1/script-view') {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({
            chapter_id: 'c1',
            base_revision_id: null,
            paragraphs: [],
            spans: [],
            render_batches: [],
            audio_groups: [],
          })
        })
      }
      if (url === '/api/speakers') {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve([])
        })
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({}) })
    }) as any
  })

  it('fetches home again when the server says the first check changed', async () => {
    render(<MemoryRouter><App /></MemoryRouter>)
    const homeFetches = () => vi.mocked(global.fetch).mock.calls.filter(([url]) => url === '/api/home').length
    await waitFor(() => expect(homeFetches()).toBeGreaterThan(0))
    await act(async () => {})
    const before = homeFetches()

    await act(async () => {
      publishStudioSocketMessage({
        type: 'studio_event', topic: 'system.events', eventKind: 'system_event',
        payload: {
          eventKind: 'system_event', message: 'Engine first start changed.',
          details: { version: 1, kind: 'engine_first_start', engineId: 'xtts', state: 'enabled' },
        },
      })
    })

    await waitFor(() => expect(homeFetches()).toBeGreaterThan(before))
  })

  describe('progress clock wiring', () => {
    let serverPaused = false

    beforeEach(() => {
      serverPaused = false
      wsConnected = true
      resetProgressClockForTests()
      const answer = global.fetch
      global.fetch = vi.fn((url, init) => url === '/api/home'
        ? Promise.resolve({ ok: true, json: () => Promise.resolve({ projects: [], speaker_profiles: [], paused: serverPaused }) })
        : answer(url, init)) as any
    })

    afterEach(() => {
      wsConnected = true
      resetProgressClockForTests()
    })

    const clockHeld = () => {
      const now = Date.now()
      const spy = vi.spyOn(Date, 'now').mockReturnValue(now + 60_000)
      const first = progressNow()
      spy.mockReturnValue(now + 120_000)
      const second = progressNow()
      spy.mockRestore()
      return first === second
    }

    const app = () => (
      <MemoryRouter>
        <App />
      </MemoryRouter>
    )

    const ready = () => waitFor(() => {
      expect(screen.getByTestId('layout-root')).toHaveAttribute('data-shell-hydration', 'ready')
    })

    it('holds the clock when the app loads paused', async () => {
      serverPaused = true
      render(app())
      await waitFor(() => expect(clockHeld()).toBe(true))
    })

    it('holds the clock on a queue_paused event', async () => {
      render(app())
      await ready()
      expect(clockHeld()).toBe(false)

      serverPaused = true
      act(() => {
        publishStudioSocketMessage({
          type: 'studio_event',
          version: 1,
          topic: 'queue.items',
          eventKind: 'queue_paused',
          ids: {},
          payload: { paused: true },
        })
      })

      expect(clockHeld()).toBe(true)
    })

    it('picks up a pause it missed while the socket was down', async () => {
      const { rerender } = render(app())
      await ready()

      wsConnected = false
      rerender(app())
      serverPaused = true
      expect(clockHeld()).toBe(false)
      wsConnected = true
      rerender(app())

      await waitFor(() => expect(clockHeld()).toBe(true))
    })
  })

  // Guards this file's setup, not the app: if the lazy preload stops working,
  // the tests below go back to waiting on real time.
  it('test setup: a lazy-loaded route renders on its first commit, with no Suspense fallback to wait out', async () => {
    expect(routeModules.length).toBeGreaterThan(0)
    await act(async () => {
      render(
        <MemoryRouter initialEntries={['/queue']}>
          <App />
        </MemoryRouter>
      )
    })
    expect(screen.getByRole('heading', { level: 2, name: 'Queue' })).toBeTruthy()
  })

  it('surfaces a retryable error banner with accurate copy and recovers on the auto-poll (F15)', async () => {
    vi.useFakeTimers()
    let homeCallCount = 0
    global.fetch = vi.fn((url) => {
      if (url === '/api/home') {
        homeCallCount++
        if (homeCallCount === 1) {
          return Promise.reject(new Error('network down'))
        }
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ projects: [], speaker_profiles: [], paused: false })
        })
      }
      if (url === '/api/jobs') return Promise.resolve({ ok: true, json: () => Promise.resolve([]) })
      if (url === '/api/processing_queue') return Promise.resolve({ ok: true, json: () => Promise.resolve([]) })
      if (url === '/api/projects') return Promise.resolve({ ok: true, json: () => Promise.resolve([]) })
      if (url === '/api/speakers') return Promise.resolve({ ok: true, json: () => Promise.resolve([]) })
      return Promise.resolve({ ok: true, json: () => Promise.resolve({}) })
    }) as any

    render(
      <MemoryRouter>
        <App />
      </MemoryRouter>
    )

    // Flush the initial (rejected) fetch with no real timers.
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(screen.getByTestId('startup-error-indicator')).toBeTruthy()
    expect(screen.getByText(/Couldn't reach Audiobook Studio/)).toBeTruthy()
    // Exact string, not a substring match — pins the dash rendering as a real
    // "—" character rather than a literal "—" escape sequence (JSX text
    // children do not process JS string escapes the way a JS string literal does).
    expect(screen.getByText('network down — retrying automatically…')).toBeTruthy()

    // The 1s auto-poll recovers without any button press.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1100)
    })
    expect(homeCallCount).toBe(2)
    expect(screen.queryByTestId('startup-error-indicator')).toBeFalsy()
  })

  it('recovers from the manual retry button alone, before the 1s auto-poll would fire (F15)', async () => {
    vi.useFakeTimers()
    let homeCallCount = 0
    global.fetch = vi.fn((url) => {
      if (url === '/api/home') {
        homeCallCount++
        if (homeCallCount === 1) {
          return Promise.reject(new Error('network down'))
        }
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ projects: [], speaker_profiles: [], paused: false })
        })
      }
      if (url === '/api/jobs') return Promise.resolve({ ok: true, json: () => Promise.resolve([]) })
      if (url === '/api/processing_queue') return Promise.resolve({ ok: true, json: () => Promise.resolve([]) })
      if (url === '/api/projects') return Promise.resolve({ ok: true, json: () => Promise.resolve([]) })
      if (url === '/api/speakers') return Promise.resolve({ ok: true, json: () => Promise.resolve([]) })
      return Promise.resolve({ ok: true, json: () => Promise.resolve({}) })
    }) as any

    render(
      <MemoryRouter>
        <App />
      </MemoryRouter>
    )

    // Flush the initial (rejected) fetch — a direct call, not scheduled via a timer.
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(screen.getByTestId('startup-error-indicator')).toBeTruthy()
    expect(homeCallCount).toBe(1)

    fireEvent.click(screen.getByTestId('startup-retry-button'))

    // Advance only past the 300ms manual-retry debounce — well short of the
    // 1000ms auto-poll retry timer. A passing assertion here can only be
    // explained by the button's own refetch, not the background poll (which
    // a prior version of this test could not distinguish from — it advanced
    // 2000ms and passed even with the button's onClick neutered).
    await act(async () => {
      await vi.advanceTimersByTimeAsync(310)
    })

    expect(homeCallCount).toBe(2)
    expect(screen.queryByTestId('startup-error-indicator')).toBeFalsy()
  })

  it('does not claim an automatic retry is running when a post-startup refetch fails (F15)', async () => {
    let homeCallCount = 0
    global.fetch = vi.fn((url) => {
      if (url === '/api/home') {
        homeCallCount++
        if (homeCallCount === 1) {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve({ projects: [], speaker_profiles: [], paused: false })
          })
        }
        return Promise.reject(new Error('later failure'))
      }
      if (url === '/api/jobs') return Promise.resolve({ ok: true, json: () => Promise.resolve([]) })
      if (url === '/api/processing_queue') return Promise.resolve({ ok: true, json: () => Promise.resolve([]) })
      if (url === '/api/projects') return Promise.resolve({ ok: true, json: () => Promise.resolve([]) })
      if (url === '/api/speakers') return Promise.resolve({ ok: true, json: () => Promise.resolve([]) })
      return Promise.resolve({ ok: true, json: () => Promise.resolve({}) })
    }) as any

    render(
      <MemoryRouter>
        <App />
      </MemoryRouter>
    )

    await waitFor(() => {
      expect(screen.getByTestId('layout-root')).toBeTruthy()
    })
    expect(homeCallCount).toBe(1)

    // queue.items/queue_paused is wired to refetchHome via useJobs' onPauseUpdate,
    // giving us a real, contract-shaped way to trigger a POST-startup refetch
    // (the one-shot startup poll loop has already exited by this point).
    // The refetch is debounced 300 ms; fake timers step past it (#470).
    vi.useFakeTimers()
    act(() => {
      publishStudioSocketMessage({
        type: 'studio_event',
        version: 1,
        topic: 'queue.items',
        eventKind: 'queue_paused',
        ids: {},
        payload: { paused: true },
      })
    })

    await act(async () => {
      await vi.advanceTimersByTimeAsync(300)
    })
    expect(homeCallCount).toBe(2)
    expect(screen.getByTestId('startup-error-indicator')).toBeTruthy()
    expect(screen.queryByText(/retrying automatically/i)).toBeFalsy()
  })

  it('reloads the open book once when clearing the queue cancels several jobs', async () => {
    const chapterReads = () => vi.mocked(global.fetch).mock.calls.filter(([url]) => url === '/api/projects/p1/chapters').length
    render(
      <MemoryRouter initialEntries={['/book/p1/contents']}>
        <App />
      </MemoryRouter>
    )
    await waitFor(() => expect(chapterReads()).toBeGreaterThan(0))
    await act(async () => {
      publishStudioSocketMessage({ type: 'jobs_snapshot', jobs: ['a', 'b', 'c', 'd'].map(id => ({ id, status: 'queued', progress: 0 })) })
    })
    vi.useFakeTimers()
    await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
    const before = chapterReads()

    for (const left of [3, 2, 1, 0]) {
      await act(async () => {
        publishStudioSocketMessage({ type: 'jobs_snapshot', jobs: ['a', 'b', 'c', 'd'].slice(0, left).map(id => ({ id, status: 'queued', progress: 0 })) })
        await vi.advanceTimersByTimeAsync(50)
      })
    }
    await act(async () => { await vi.advanceTimersByTimeAsync(1000) })

    expect(chapterReads() - before).toBe(1)
  })

  it('proves only one websocket transport is mounted from App', async () => {
    mockUseWebSocket.mockClear()
    render(
      <MemoryRouter>
        <App />
      </MemoryRouter>
    )
    await waitFor(() => {
      expect(screen.getByTestId('layout-root')).toBeTruthy()
    })
    expect(activeConnections).toBe(1)
  })

  it('reports reconnecting and recovering statuses during WS loss', async () => {
    wsConnected = true;
    const { rerender } = render(
      <MemoryRouter>
        <App />
      </MemoryRouter>
    )

    await waitFor(() => {
      expect(screen.getByTestId('layout-root')).toHaveAttribute('data-shell-hydration', 'ready')
    })

    // Simulate WS loss
    wsConnected = false;
    rerender(
      <MemoryRouter>
        <App />
      </MemoryRouter>
    )

    await waitFor(() => {
      expect(screen.getByTestId('layout-root')).toHaveAttribute('data-shell-hydration', 'reconnecting')
    })

    // Restore WS - should go to 'recovering' if refreshQueue('reconnect') is called
    act(() => {
      wsConnected = true;
    });

    let resolveReconnect: any;
    global.fetch = vi.fn().mockReturnValue(new Promise(resolve => { resolveReconnect = resolve; }));

    rerender(
      <MemoryRouter>
        <App />
      </MemoryRouter>
    )

    await waitFor(() => {
      expect(screen.getByTestId('layout-root')).toHaveAttribute('data-shell-hydration', 'recovering')
    }, { timeout: 2000 })

    resolveReconnect({ ok: true, json: () => Promise.resolve([]) });

    await waitFor(() => {
      expect(screen.getByTestId('layout-root')).toHaveAttribute('data-shell-hydration', 'ready')
    })
  })

  it('switches tabs', async () => {
    render(
      <MemoryRouter>
        <App />
      </MemoryRouter>
    )
    await waitFor(() => {
        expect(screen.getByTestId('layout-root')).toBeTruthy()
    })

    // The sidebar Queue item opens the queue slide-out over the page.
    const queueItem = screen.getAllByRole('button', { name: /^Queue/ })[0]
    fireEvent.click(queueItem)

    const drawer = await screen.findByRole('dialog', { name: 'Queue' })
    expect(await within(drawer).findByText('Queue is empty')).toBeTruthy()
    fireEvent.keyDown(drawer, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Queue' })).toBeNull())

    const voicesTab = screen.getAllByRole('button', { name: 'Voices' })[0]
    fireEvent.click(voicesTab)

    // The Voices page names itself with a heading and shows its voice list.
    expect(await screen.findByRole('heading', { level: 1, name: 'Voices' })).toBeTruthy()
    expect(await screen.findByRole('complementary', { name: 'Voice list' })).toBeTruthy()
  })

  it('folds the old Activity page into the Queue page', async () => {
    render(
      <MemoryRouter initialEntries={['/activity']}>
        <App />
        <LocationProbe />
      </MemoryRouter>
    )

    await waitFor(() => {
      expect(screen.getByTestId('location-probe')).toHaveTextContent('/queue')
      expect(screen.getByRole('heading', { level: 2, name: 'Queue' })).toBeTruthy()
    })

    expect(screen.getByText('Stats')).toBeTruthy()
  })

  it('redirects project routes into the book pipeline while preserving query params', async () => {
    render(
      <MemoryRouter initialEntries={['/project/p1?tab=characters&foo=bar']}>
        <LocationProbe />
        <App />
      </MemoryRouter>
    )

    // tab=characters maps to the 'cast' tab in the new IA
    await waitFor(() => {
      expect(screen.getByTestId('location-probe')).toHaveTextContent('/book/p1/cast')
    })

    const search = new URLSearchParams(screen.getByTestId('location-probe').textContent?.split('?')[1] || '')
    expect(search.get('foo')).toBe('bar')
    expect(search.has('tab')).toBe(false)
  })

  it('sends an old project details bookmark to the Book stage (#501)', async () => {
    render(
      <MemoryRouter initialEntries={['/project/p1/details']}>
        <LocationProbe />
        <App />
      </MemoryRouter>
    )

    // The screen is gone; its path redirects to the Book stage.
    await waitFor(() => {
      expect(screen.getByTestId('location-probe')).toHaveTextContent('/book/p1/book')
    })
    expect(screen.getByTestId('location-probe')).not.toHaveTextContent('/details')
  })

  it('redirects chapter routes into the chapter workspace with the chapter path', async () => {
    render(
      <MemoryRouter initialEntries={['/chapter/c1?foo=bar']}>
        <LocationProbe />
        <App />
      </MemoryRouter>
    )

    // Legacy /chapter/:id routes now land in the chapter workspace
    await waitFor(() => {
      expect(screen.getByTestId('location-probe')).toHaveTextContent('/book/p1/chapter/c1')
    })

    const search = new URLSearchParams(screen.getByTestId('location-probe').textContent?.split('?')[1] || '')
    expect(search.get('foo')).toBe('bar')
  })

  it('shows developer rail links in dev mode and marks progress test active', async () => {
    act(() => {
      setDevModeEnabled(true)
    })

    render(
      <MemoryRouter initialEntries={['/progress-test']}>
        <App />
      </MemoryRouter>
    )

    await waitFor(() => {
      expect(screen.getByText('Progress Bar Test')).toBeTruthy()
    })

    expect(screen.getAllByText('Developer').length).toBeGreaterThan(0)
    expect(
      screen
        .getAllByRole('button', { name: 'Progress test' })
        .some((button) => button.getAttribute('aria-current') === 'page')
    ).toBe(true)
    expect(screen.getAllByRole('button', { name: 'Event stream' }).length).toBeGreaterThan(0)
  })

  it('keeps direct dev routes available when the developer rail group is hidden', async () => {
    render(
      <MemoryRouter initialEntries={['/event-stream']}>
        <App />
      </MemoryRouter>
    )

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /all/i })).toBeInTheDocument()
    })

    expect(screen.queryByText('DEVELOPER')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Progress test' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Event stream' })).toBeNull()
  })

  it('opens the deep-linked engines page', async () => {
    render(
      <MemoryRouter initialEntries={['/settings/engines']}>
        <App />
      </MemoryRouter>
    )

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Engines' })).toBeTruthy()
    })

    expect(
      screen.getAllByRole('button', { name: /Engines/i }).some((button) => button.getAttribute('aria-current') === 'page')
    ).toBe(true)
  })

  it('redirects deep-linked api settings tabs to Outside apps', async () => {
    render(
      <MemoryRouter initialEntries={['/settings/api/']}>
        <App />
      </MemoryRouter>
    )

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Outside apps' })).toBeTruthy()
    })

    expect(screen.getByRole('link', { name: /Developer guide/ })).toHaveAttribute(
      'href',
      '/help/api/overview'
    )
  })

  it('opens a chapter route by resolving the parent project from chapter details', async () => {
    render(
      <MemoryRouter initialEntries={['/chapter/c1']}>
        <App />
      </MemoryRouter>
    )

    // The chapter workspace header shows the back-to-Contents button; that uniquely
    // identifies we landed in the chapter workspace (not a loading placeholder).
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Back to Contents' })).toBeTruthy()
    })

    expect(screen.queryByText('Loading chapter...')).toBeFalsy()
  })

  it('renders live socket messages on the standalone page', async () => {
    render(
      <MemoryRouter initialEntries={['/event-stream']}>
        <App />
      </MemoryRouter>
    )

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /all/i })).toBeInTheDocument()
    })

    act(() => {
      publishStudioSocketMessage({
        type: 'studio_event',
        version: 1,
        topic: 'queue.items',
        eventKind: 'queue_item_status',
        ids: { jobId: 'job-live' },
        payload: { status: 'running' },
      })
    })

    await waitFor(() => {
      expect(screen.getByText('running')).toBeInTheDocument()
    })
  })
})
