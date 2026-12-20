import React from 'react';
import { CanvasHudContent } from './WorkspaceContext';

interface PaintingHudProps {
  /** Text after the dot, e.g. "Painting Marcus · click a sentence". */
  message: string;
  /** CSS color of the armed character's dot; a token or the character color. */
  color?: string;
}

/**
 * Floating capsule at the top of the canvas that says what the next click
 * will do. Cast shows it while a brush is armed.
 */
export const PaintingHud: React.FC<PaintingHudProps> = ({ message, color }) => (
  <CanvasHudContent>
    <div className="painting-hud" role="status" data-testid="painting-hud">
      {color && <span className="painting-hud__dot" style={{ background: color }} aria-hidden="true" />}
      <span>{message}</span>
    </div>
  </CanvasHudContent>
);
