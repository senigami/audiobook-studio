import type { DirectorsTool } from './types';
import { CastTool } from './CastTool';
import { BoothTool } from './BoothTool';
import { ReviseTool } from './ReviseTool';
import { WriteTool } from './WriteTool';
import { AuditionTool } from './AuditionTool';
import { CastingCallTool } from './CastingCallTool';
import { ScriptSupervisorPlaceholder, PluginPlaceholder } from './placeholders';

/**
 * The chapter workspace's tool registry. Mode entries (group "mode") become
 * the toolbar's segmented control in this order, with their shortcuts;
 * utility entries (group "tool") are listed under Tools in the overflow menu.
 * Adding a tool means adding an entry here, not editing the console.
 *
 * Labels and shortcuts are set here so the workspace's vocabulary lives in
 * one place: the booth mode keeps its internal id and reads as Listen.
 */
export const directorsConsoleTools: DirectorsTool[] = [
  { ...CastTool, shortcut: 'V', group: 'mode' },
  { ...BoothTool, label: 'Listen', shortcut: 'R', group: 'mode' },
  { ...ReviseTool, shortcut: 'E', group: 'mode', description: 'Revise: fix one line, other audio untouched' },
  { ...WriteTool, shortcut: 'W', group: 'mode' },
  AuditionTool,
  CastingCallTool,
  ScriptSupervisorPlaceholder,
  PluginPlaceholder
];
