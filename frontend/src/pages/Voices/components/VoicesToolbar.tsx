import React from 'react';
import { CheckSquare, Download, Info, MoreHorizontal, Plus, Upload, X } from 'lucide-react';
import { ToolbarActions } from '@/app/layout/ToolbarActions';
import { ActionMenu } from '@/components/ui/ActionMenu';

export type VoicesTab = 'local' | 'discover';

interface VoicesToolbarProps {
    activeTab: VoicesTab;
    onTabChange: (tab: VoicesTab) => void;
    isImportingVoice: boolean;
    importInputRef: React.RefObject<HTMLInputElement | null>;
    onImportFile: (file: File | null) => void;
    exportVoiceDisabled: boolean;
    onExportClick: () => void;
    selectMode: boolean;
    onToggleSelectMode: () => void;
    onGuideClick: () => void;
    onCreateClick: () => void;
}

/**
 * The Voices toolbar (M4, #547): My voices / Discover, Import, a More menu
 * (Export, Select, Recording guide) and "+ New voice". It sits in the window
 * toolbar beside the "Voices" title on desktop and on its own row at phone
 * width, like the Library's (ToolbarActions).
 */
export const VoicesToolbar: React.FC<VoicesToolbarProps> = ({
    activeTab,
    onTabChange,
    isImportingVoice,
    importInputRef,
    onImportFile,
    exportVoiceDisabled,
    onExportClick,
    selectMode,
    onToggleSelectMode,
    onGuideClick,
    onCreateClick,
}) => (
    <ToolbarActions label="Voices controls">
        <div className="voices-toolbar__segmented" role="group" aria-label="Voice library">
            {(['local', 'discover'] as const).map(tab => (
                <button
                    key={tab}
                    type="button"
                    className={`voices-toolbar__segment${activeTab === tab ? ' voices-toolbar__segment--selected' : ''}`}
                    aria-pressed={activeTab === tab}
                    onClick={() => onTabChange(tab)}
                >
                    {tab === 'local' ? 'My voices' : 'Discover'}
                </button>
            ))}
        </div>

        <input
            ref={importInputRef}
            type="file"
            accept=".zip,application/zip"
            aria-label="Import voice bundle file"
            className="voices-toolbar__file-input"
            onChange={(event) => onImportFile(event.target.files?.[0] || null)}
        />
        <button
            type="button"
            className="voices-toolbar__icon-btn"
            aria-label={isImportingVoice ? 'Importing voice' : 'Import voice'}
            title={isImportingVoice ? 'Importing voice' : 'Import voice'}
            disabled={isImportingVoice}
            onClick={() => importInputRef.current?.click()}
        >
            <Upload size={16} aria-hidden="true" />
        </button>

        <ActionMenu
            trigger={
                <span className="voices-toolbar__icon-btn" aria-hidden="true">
                    <MoreHorizontal size={16} />
                </span>
            }
            items={[
                { label: 'Export voice…', icon: Download, disabled: exportVoiceDisabled, onClick: onExportClick },
                ...(activeTab === 'local'
                    ? [{
                        label: selectMode ? 'Stop selecting' : 'Select voices',
                        icon: selectMode ? X : CheckSquare,
                        onClick: onToggleSelectMode,
                    }]
                    : []),
                { isDivider: true },
                { label: 'Recording guide', icon: Info, onClick: onGuideClick },
            ]}
        />

        <button type="button" className="btn-primary voices-toolbar__new" onClick={onCreateClick} aria-label="New voice" title="New voice">
            <Plus size={15} strokeWidth={2.5} aria-hidden="true" />
            <span className="voices-toolbar__new-label">New voice</span>
        </button>
    </ToolbarActions>
);
