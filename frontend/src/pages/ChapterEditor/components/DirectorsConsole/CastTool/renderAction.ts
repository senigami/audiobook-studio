/**
 * Maps the chapter's queue state (useStudioChapter's queueButtonLabel and
 * queueButtonTitle) to the status bar's Render button. A blocked render keeps
 * its verb ("Render chapter"), is disabled, and carries the reason for the
 * banner above the text (M3); the label never names a state such as
 * "Disabled".
 */
export interface CastRenderAction {
  label: string;
  blockedReason?: string;
}

export const ALL_ENGINES_OFF_REASON = 'All voice engines are turned off. Turn one on from the Engines page.';

export function castRenderAction(queueButtonLabel: string, queueButtonTitle: string): CastRenderAction {
  switch (queueButtonLabel) {
    case 'Rebuild':
      return { label: 'Re-render chapter' };
    case 'Complete':
      return { label: 'Complete render' };
    case 'Queue':
      return { label: 'Render chapter' };
    case 'Disabled':
      return { label: 'Render chapter', blockedReason: ALL_ENGINES_OFF_REASON };
    case 'Unavailable':
      return { label: 'Render chapter', blockedReason: queueButtonTitle || 'The chapter voice is unavailable.' };
    default:
      return { label: queueButtonLabel };
  }
}
