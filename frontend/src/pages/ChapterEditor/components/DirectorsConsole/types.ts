import type { ComponentType } from 'react';

/**
 * Registration contract for a chapter workspace tool.
 *
 * Each tool module exports one of these from its `index.tsx`; registry.ts
 * lists them in order. Tool bodies take no props: anything stateful they
 * need to tell the workspace (status numbers, overflow commands, inspector
 * content, what to do on leaving the mode) goes through WorkspaceContext,
 * never through fields on this static object.
 */
export interface DirectorsTool {
  id: string;
  label: string;
  /**
   * Optional longer description of the tool. Falls back to `label`.
   */
  description?: string;
  icon: ComponentType<{ size?: number; 'aria-hidden'?: boolean | 'true' | 'false' }>;
  component: ComponentType;
  /** Single-letter mode shortcut shown in the toolbar (V, R, E, W). */
  shortcut?: string;
  demoPlaceholder?: boolean;
  /** Stateless hooks only; a tool with state registers useModeExit instead. */
  onModeEnter?: () => void;
  onModeExit?: () => void;
  /**
   * `'mode'` entries appear in the toolbar's segmented control; `'tool'`
   * entries (Audition, Casting Call, Script Supervisor, Plugin) are listed in the
   * overflow menu. Defaults to `'mode'`.
   */
  group?: 'mode' | 'tool';
  /** A utility tool that also works at phone width, listed in More there. */
  phone?: boolean;
}
