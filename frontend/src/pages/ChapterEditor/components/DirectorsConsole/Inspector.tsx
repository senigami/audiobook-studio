import React, { useId } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';

interface InspectorProps {
  hidden: boolean;
  /** Receives the element the active tool's InspectorContent portals into. */
  slotRef: (el: HTMLDivElement | null) => void;
  /** Shown above the tool's content when set (the Pronunciation panel). */
  overlay?: React.ReactNode;
  label: string;
  /**
   * `column`: the full-height right-hand column (desktop). `sheet`: a bottom
   * sheet above the phone's mode bar, collapsed to its compact form until
   * its grabber expands it.
   */
  presentation?: 'column' | 'sheet';
  expanded?: boolean;
  onExpandedChange?: (expanded: boolean) => void;
}

/**
 * The inspector. It stays mounted while hidden so a tool's inspector content
 * keeps its state across a toggle. On a desktop it is a full-height column
 * whose content stays in view while the text scrolls; on a phone it is a
 * sheet (M3).
 */
export const Inspector: React.FC<InspectorProps> = ({
  hidden,
  slotRef,
  overlay,
  label,
  presentation = 'column',
  expanded = false,
  onExpandedChange,
}) => {
  const bodyId = useId();
  const isSheet = presentation === 'sheet';
  const className = [
    'workspace-inspector',
    isSheet ? 'workspace-inspector--sheet' : '',
    isSheet && expanded ? 'workspace-inspector--expanded' : '',
  ].filter(Boolean).join(' ');

  return (
    <section className={className} aria-label={label} data-testid="inspector" hidden={hidden}>
      {isSheet && (
        <button
          type="button"
          className="workspace-inspector__grabber"
          aria-expanded={expanded}
          aria-controls={bodyId}
          aria-label={expanded ? `Collapse ${label}` : `Expand ${label}`}
          onClick={() => onExpandedChange?.(!expanded)}
          data-testid="inspector-grabber"
        >
          <span className="workspace-inspector__grabber-bar" aria-hidden="true" />
          {expanded ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronUp size={14} aria-hidden="true" />}
        </button>
      )}
      <div className="workspace-inspector__inner" id={bodyId}>
        {overlay}
        <div className="workspace-inspector__slot" ref={slotRef} hidden={Boolean(overlay)} />
      </div>
    </section>
  );
};
