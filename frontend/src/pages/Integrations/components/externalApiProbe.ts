import type { StatusCapsuleTone } from '@/components/ui/StatusCapsule';

/** An HTTP status, or the probe has not answered yet / could not reach the server. */
export type ProbeResult = number | 'checking' | 'no-answer';

/** What the Try it capsule says for the server's answer to a keyless GET /api/v1/tts/engines. */
export function describeProbe(probe: ProbeResult): { label: string; tone: StatusCapsuleTone } {
  if (probe === 'checking') return { label: 'Checking...', tone: 'neutral' };
  if (probe === 'no-answer') return { label: 'No answer', tone: 'error' };
  if (probe === 403) return { label: 'Off \u00b7 403', tone: 'neutral' };
  if (probe === 401) return { label: 'On \u00b7 key needed', tone: 'success' };
  if (probe === 429) return { label: 'Busy \u00b7 429', tone: 'neutral' };
  // A keyless request must never succeed (there is no open mode); say so loudly.
  if (probe >= 200 && probe < 300) return { label: `Open \u00b7 ${probe}`, tone: 'error' };
  return { label: `Error \u00b7 ${probe}`, tone: 'error' };
}
