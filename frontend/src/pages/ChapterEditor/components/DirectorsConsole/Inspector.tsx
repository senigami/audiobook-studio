import React from 'react';

interface InspectorProps {
  hidden: boolean;
  /** Receives the element the active tool's InspectorContent portals into. */
  slotRef: (el: HTMLDivElement | null) => void;
  /** Shown above the tool's content when set (the Lexicon panel). */
  overlay?: React.ReactNode;
  label: string;
}

/**
 * The right-hand inspector column. It stays mounted while hidden so a tool's
 * inspector content keeps its state across a toggle.
 */
export const Inspector: React.FC<InspectorProps> = ({ hidden, slotRef, overlay, label }) => (
  <aside className="workspace-inspector" aria-label={label} data-testid="inspector" hidden={hidden}>
    {overlay}
    <div className="workspace-inspector__slot" ref={slotRef} hidden={Boolean(overlay)} />
  </aside>
);
