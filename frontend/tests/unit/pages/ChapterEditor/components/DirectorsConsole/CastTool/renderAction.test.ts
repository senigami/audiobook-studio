import { describe, expect, it } from 'vitest';
import { ALL_ENGINES_OFF_REASON, castRenderAction } from '@/pages/ChapterEditor/components/DirectorsConsole/CastTool/renderAction';

describe('castRenderAction', () => {
  it('names the action for each render state', () => {
    expect(castRenderAction('Queue', 'Queue Chapter')).toEqual({ label: 'Render chapter' });
    expect(castRenderAction('Rebuild', '')).toEqual({ label: 'Re-render chapter' });
    expect(castRenderAction('Complete', '')).toEqual({ label: 'Complete render' });
  });

  it('keeps the Render chapter verb when no engine is on, and gives the reason', () => {
    expect(castRenderAction('Disabled', 'whatever')).toEqual({ label: 'Render chapter', blockedReason: ALL_ENGINES_OFF_REASON });
  });

  it('keeps the verb when the chapter voice is unavailable, with the hook’s reason or a plain fallback', () => {
    expect(castRenderAction('Unavailable', 'XTTS is turned off.')).toEqual({ label: 'Render chapter', blockedReason: 'XTTS is turned off.' });
    expect(castRenderAction('Unavailable', '')).toEqual({ label: 'Render chapter', blockedReason: 'The chapter voice is unavailable.' });
  });
});
