/**
 * The first engine check as the pages show it. Entries and socket frames are the
 * server's shapes (live-events.md, engines-and-plugins.md); only `fetch` is faked.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { FirstStartNote } from '@/components/FirstStartNote';
import { useEngineFirstStartEvents } from '@/hooks/useEngineFirstStartEvents';
import { NoEngineBanner } from '@/pages/Engines/components/NoEngineBanner';
import { engineStatusCapsule } from '@/pages/Engines/components/engineStatus';
import { WelcomePage } from '@/pages/Welcome/WelcomePage';
import { publishStudioSocketMessage } from '@/store/studioSocketBus';
import type { TtsEngine } from '@/types';
import { ENGINES_CHANGED_EVENT } from '@/utils/engineEvents';
import { resolveVoiceEngineStatus } from '@/utils/chapterEditorHelpers';
import { downloadSizeText, voiceFirstStartEngine } from '@/utils/firstStart';

const engine = (over: Partial<TtsEngine> = {}): TtsEngine => ({
  engine_id: 'alpha', display_name: 'Alpha (Local)', enabled: false, verified: false,
  status: 'unverified', resource: { download_mb: 1800 }, behavior: {}, cloud: false, ...over,
}) as unknown as TtsEngine;
const checking = () => engine({ first_start: { version: 1, state: 'checking', error: null } });
const failed = () => engine({ first_start: { version: 1, state: 'failed', error: 'model failed to load' } });
const welcome = (engines?: TtsEngine[]) => render(<MemoryRouter><WelcomePage engines={engines} /></MemoryRouter>);

afterEach(() => vi.restoreAllMocks());

describe('Welcome', () => {
  it('claims nothing while the engine list loads', () => {
    welcome(undefined);
    expect(screen.queryByText('Ready to go')).toBeNull();
    welcome([]);
    expect(screen.queryByText('Ready to go')).toBeNull();
  });

  it('says the voices are getting ready, with the size and no long dash', () => {
    const { container } = welcome([checking()]);
    expect(screen.getByText('Getting voices ready')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe(
      'Alpha (Local) is getting ready. The first time, it downloads a voice model of about 1.8 GB. You can add books and text now.',
    );
    expect(screen.queryByText('Ready to go')).toBeNull();
    expect(container.textContent).not.toContain('\u2014');
  });

  it('says voices need attention and links to Engines after a failed check', () => {
    welcome([failed()]);
    expect(screen.getByText('Voices need attention')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open Engines' }).getAttribute('href')).toBe('/engines');
  });

  it('is ready once the engine is on', () => {
    welcome([engine({ enabled: true, status: 'ready' })]);
    expect(screen.getByText('Ready to go')).toBeTruthy();
  });
});

describe('download size', () => {
  it.each([[{}], [{ download_mb: 0 }]])('says nothing for %o', (resource) => {
    expect(downloadSizeText(engine({ resource }))).toBeNull();
    welcome([engine({ resource, first_start: { version: 1, state: 'checking', error: null } })]);
    expect(screen.getByRole('status').textContent).toBe('Alpha (Local) is getting ready. You can add books and text now.');
  });
});

describe('Cast, Contents and Voices note', () => {
  const note = (e: TtsEngine, others: TtsEngine[] = []) => render(<MemoryRouter><FirstStartNote engine={e} engines={[e, ...others]} /></MemoryRouter>);

  it('offers nothing to press while the check runs', () => {
    note(checking());
    expect(screen.getByRole('status').textContent).toContain('Alpha (Local) is getting ready');
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.queryByText(/Turn it on/)).toBeNull();
  });

  it('names only this engine\'s voices when another engine speaks, and all voices when none does', () => {
    const { unmount } = note(failed(), [engine({ engine_id: 'beta', enabled: true, status: 'ready' })]);
    expect(screen.getByRole('status')).toHaveTextContent("Alpha (Local) voices can't speak yet.");
    unmount();
    note(failed(), [engine({ engine_id: 'beta' })]);
    expect(screen.getByRole('status')).toHaveTextContent("Voices can't speak yet.");
    expect(screen.getByRole('status')).not.toHaveTextContent("Alpha (Local) voices can't");
  });

  it('has one Open Engines link when the check failed', () => {
    note(failed());
    expect(screen.getByRole('link', { name: 'Open Engines' })).toBeTruthy();
    expect(screen.queryByText(/Turn it on/)).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('is only for a voice waiting on that check', () => {
    const engines = [checking(), engine({ engine_id: 'beta', first_start: null })];
    expect(voiceFirstStartEngine({ enabled: false, engineId: 'alpha' }, engines)?.engine_id).toBe('alpha');
    expect(voiceFirstStartEngine({ enabled: false, engineId: 'beta' }, engines)).toBeNull();
    expect(voiceFirstStartEngine({ enabled: true, engineId: 'alpha' }, engines)).toBeNull();
  });

  it('leaves a deleted voice to ask for another voice', () => {
    const others = [{ name: 'Aria', engine: 'alpha' }] as never[];
    const status = resolveVoiceEngineStatus('Gone', [checking()], others);
    expect(status.message).toContain('Choose an available voice');
    expect(voiceFirstStartEngine(status, [checking()])).toBeNull();
  });
});

describe('Engines banner', () => {
  const banner = (e: TtsEngine, onRetry = vi.fn().mockResolvedValue(undefined)) => {
    render(<NoEngineBanner engines={[e]} onTurnOn={vi.fn()} onRetry={onRetry} />);
    return onRetry;
  };

  it('has no button while the engine gets ready', () => {
    banner(checking());
    expect(screen.getByText('Alpha (Local) is getting ready')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
    expect(engineStatusCapsule(checking()).label).toBe('Getting ready');
  });

  it('runs the check again from Try again', () => {
    const onRetry = banner(failed());
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(engineStatusCapsule(failed()).label).toBe('Check failed');
  });

  it('does not say voices are silent when another engine is on', () => {
    const other = engine({ engine_id: 'beta', display_name: 'Beta', enabled: true, status: 'ready' });
    render(<NoEngineBanner engines={[failed(), other]} onTurnOn={vi.fn()} onRetry={vi.fn()} />);
    expect(screen.getByRole('status')).toHaveTextContent("Alpha (Local) couldn't get ready");
    expect(screen.getByRole('status')).not.toHaveTextContent("voices can't speak");
  });
});

describe('a change on an open page', () => {
  const Listener = () => { useEngineFirstStartEvents(); return null; };
  const frame = (details: Record<string, unknown>) => ({
    type: 'studio_event', topic: 'system.events', eventKind: 'system_event',
    payload: { eventKind: 'system_event', message: 'Engine first start changed.', details },
  });

  it('asks for the engine list again on a first start frame only', () => {
    const changed = vi.fn();
    window.addEventListener(ENGINES_CHANGED_EVENT, changed);
    render(<Listener />);
    act(() => {
      publishStudioSocketMessage(frame({ version: 1, kind: 'something_else' }));
      publishStudioSocketMessage(frame({ version: 2, kind: 'engine_first_start', engineId: 'alpha', state: 'enabled' }));
    });
    expect(changed).not.toHaveBeenCalled();
    act(() => publishStudioSocketMessage(frame({ version: 1, kind: 'engine_first_start', engineId: 'alpha', state: 'enabled' })));
    expect(changed).toHaveBeenCalledTimes(1);
    window.removeEventListener(ENGINES_CHANGED_EVENT, changed);
  });
});
