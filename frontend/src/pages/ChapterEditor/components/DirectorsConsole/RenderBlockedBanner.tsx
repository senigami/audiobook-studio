import React from 'react';
import { CircleAlert } from 'lucide-react';

interface RenderBlockedBannerProps {
  /** Why the chapter cannot render, in plain words. */
  reason?: string;
  /** Opens the Engines page, where engines are turned on and verified. */
  onOpenEngines?: () => void;
}

/**
 * Says why Render chapter is turned off and offers the fix (M3). The button
 * keeps its verb; this banner carries the reason, the way a blocked action
 * on macOS stays labelled and a sheet or banner explains it.
 */
export const RenderBlockedBanner: React.FC<RenderBlockedBannerProps> = ({ reason, onOpenEngines }) => {
  if (!reason) return null;
  return (
    <section className="render-blocked" aria-label="Can't render yet" data-testid="render-blocked-banner">
      <CircleAlert size={16} aria-hidden="true" className="render-blocked__icon" />
      <div className="render-blocked__text" role="status">
        <strong>Can&rsquo;t render yet</strong>
        <span>{reason}</span>
      </div>
      {onOpenEngines && (
        <button type="button" className="btn-secondary render-blocked__fix" onClick={onOpenEngines}>
          Open Engines
        </button>
      )}
    </section>
  );
};
