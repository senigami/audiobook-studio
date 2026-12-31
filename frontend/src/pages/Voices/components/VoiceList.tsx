import React, { useState } from 'react';
import { Download, ListFilter, Plus, Search, Star, Trash2 } from 'lucide-react';
import type { TtsEngine, VoiceEngine, VoiceMetadata } from '@/types';
import type { VoiceGroup } from '@/hooks/useVoicesData';
import MultiSelect from '@/components/forms/MultiSelect';
import { StatusCapsule } from '@/components/ui/StatusCapsule';
import { getSection } from '@/pages/Voices/components/metadata/taxonomy';
import { getDefaultEngineId, getVoiceDefaultProfile, getVoiceProfileEngine } from '@/utils/voiceProfiles';
import { blockedVoiceWord } from '@/utils/voiceProfiles';

interface FacetOption { id: string; label: string; }
type EngineFilter = 'all' | 'disabled' | VoiceEngine;

export interface VoiceListFilters {
    engineFilter: EngineFilter;
    setEngineFilter: (v: EngineFilter) => void;
    engineFilterOptions: Array<{ key: EngineFilter; label: string }>;
    classFilter: string[];
    setClassFilter: (v: string[]) => void;
    classOptions: FacetOption[];
    genderFilter: string[];
    setGenderFilter: (v: string[]) => void;
    genderOptions: FacetOption[];
    ageFilter: string[];
    setAgeFilter: (v: string[]) => void;
    ageOptions: FacetOption[];
    tagFilter: string[];
    setTagFilter: (v: string[]) => void;
    tagOptions: FacetOption[];
}

interface VoiceListProps {
    /** Every voice, before search and filters: decides the empty state. */
    voiceCount: number;
    voices: VoiceGroup[];
    selectedId: string | null;
    onSelect: (voiceId: string) => void;
    engines: TtsEngine[];
    voiceMetadataMap: Map<string, VoiceMetadata>;
    buildingProfiles: Record<string, boolean>;
    searchQuery: string;
    setSearchQuery: (q: string) => void;
    filters: VoiceListFilters;
    onCreateClick: () => void;
    selectMode: boolean;
    selectedIds: Set<string>;
    onToggleSelect: (voiceId: string) => void;
    onBulkDelete: () => void;
    onBulkExport: () => void;
}

/** "Human · XTTS": the voice's class, then the engine it speaks with. */
/** "Human · XTTS · 2 variants": class, the engine it speaks with, variant count. */
export function voiceRowSubtitle(voice: VoiceGroup, meta: VoiceMetadata | undefined, engines: TtsEngine[]): string {
    const parts: string[] = [];
    const cls = meta?.attributes?.class;
    if (cls) parts.push(getSection('class')?.values.find(v => v.id === cls)?.label ?? cls);
    const profile = getVoiceDefaultProfile(voice.profiles);
    const engineId = getVoiceProfileEngine(profile) || getDefaultEngineId(engines);
    const engine = engines.find(e => e.engine_id === engineId);
    parts.push(engine?.display_name || engineId || 'No engine');
    if (voice.profiles.length > 1) parts.push(`${voice.profiles.length} variants`);
    return parts.join(' · ');
}

function activeFilterCount(f: VoiceListFilters): number {
    return (f.engineFilter !== 'all' ? 1 : 0)
        + f.classFilter.length + f.genderFilter.length + f.ageFilter.length + f.tagFilter.length;
}

/**
 * The left column of the Voices page (M4, #547): search, one Filter menu and
 * a plain list of every voice. A voice that can't speak stays in the list
 * with an "Engine off" capsule.
 */
export const VoiceList: React.FC<VoiceListProps> = ({
    voiceCount,
    voices,
    selectedId,
    onSelect,
    engines,
    voiceMetadataMap,
    buildingProfiles,
    searchQuery,
    setSearchQuery,
    filters,
    onCreateClick,
    selectMode,
    selectedIds,
    onToggleSelect,
    onBulkDelete,
    onBulkExport,
}) => {
    const [filterOpen, setFilterOpen] = useState(false);
    const filterCount = activeFilterCount(filters);
    const clearFilters = () => {
        filters.setEngineFilter('all');
        filters.setClassFilter([]);
        filters.setGenderFilter([]);
        filters.setAgeFilter([]);
        filters.setTagFilter([]);
    };

    return (
        <section className="voice-list" aria-label="Voice list">
            <div className="voice-list__search-row">
                <div className="voice-list__search">
                    <Search size={14} aria-hidden="true" className="voice-list__search-icon" />
                    <input
                        type="search"
                        aria-label="Search voices"
                        placeholder="Search voices"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                    />
                </div>
                <button
                    type="button"
                    className="voice-list__filter-btn"
                    aria-expanded={filterOpen}
                    aria-controls="voice-list-filters"
                    data-active={filterCount > 0 || undefined}
                    onClick={() => setFilterOpen(o => !o)}
                >
                    <ListFilter size={14} aria-hidden="true" />
                    {filterCount > 0 ? `Filter (${filterCount})` : 'Filter'}
                </button>
            </div>

            {filterOpen && (
                <div id="voice-list-filters" className="voice-list__filters" role="group" aria-label="Filters">
                    <label className="voice-list__filter-field">
                        <span>Engine</span>
                        <select
                            value={filters.engineFilter}
                            onChange={(e) => filters.setEngineFilter(e.target.value as EngineFilter)}
                        >
                            {filters.engineFilterOptions.map(o => (
                                <option key={o.key} value={o.key}>{o.label}</option>
                            ))}
                        </select>
                    </label>
                    {([
                        ['Class', filters.classOptions, filters.classFilter, filters.setClassFilter],
                        ['Gender', filters.genderOptions, filters.genderFilter, filters.setGenderFilter],
                        ['Age', filters.ageOptions, filters.ageFilter, filters.setAgeFilter],
                        ['Tags', filters.tagOptions, filters.tagFilter, filters.setTagFilter],
                    ] as const).map(([label, options, value, onChange]) => options.length > 0 && (
                        <div key={label} className="voice-list__filter-field" data-testid={`${label.toLowerCase()}-facet-filter`}>
                            <span>{label}</span>
                            <MultiSelect options={[...options]} value={[...value]} onChange={onChange} placeholder="Any" label={label} />
                        </div>
                    ))}
                    {filterCount > 0 && (
                        <button type="button" className="btn-ghost voice-list__clear" onClick={clearFilters}>
                            Clear filters
                        </button>
                    )}
                </div>
            )}

            {selectMode && (
                <div className="voice-list__bulk" role="toolbar" aria-label="Bulk voice actions">
                    <span>{selectedIds.size === 0 ? 'Select voices' : `${selectedIds.size} selected`}</span>
                    <button type="button" className="btn-ghost" onClick={onBulkExport} disabled={selectedIds.size === 0}>
                        <Download size={14} aria-hidden="true" /> Export
                    </button>
                    <button type="button" className="btn-ghost voice-list__bulk-delete" onClick={onBulkDelete} disabled={selectedIds.size === 0}>
                        <Trash2 size={14} aria-hidden="true" /> Delete
                    </button>
                </div>
            )}

            {voiceCount === 0 ? (
                <div className="voice-list__empty">
                    <strong>No voices yet</strong>
                    <span>Make a voice from a few clean recordings, or import a voice bundle.</span>
                    <button type="button" className="btn-primary" onClick={onCreateClick}>
                        <Plus size={15} aria-hidden="true" /> New voice
                    </button>
                </div>
            ) : voices.length === 0 ? (
                <div className="voice-list__empty">
                    <strong>No matches</strong>
                    <span>Try another search{filterCount > 0 ? ' or clear the filters' : ''}.</span>
                    {filterCount > 0 && (
                        <button type="button" className="btn-glass" onClick={clearFilters}>Clear filters</button>
                    )}
                </div>
            ) : (
                <ul className="voice-list__rows">
                    {voices.map(voice => {
                        const meta = voiceMetadataMap.get(voice.id);
                        const isSelected = selectMode ? selectedIds.has(voice.id) : voice.id === selectedId;
                        const building = voice.profiles.some(p => buildingProfiles[p.name]);
                        const isAppDefault = voice.profiles.some(p => p.is_default);
                        const subtitle = voiceRowSubtitle(voice, meta, engines);
                        const blockedWord = voice.canSpeak ? null : blockedVoiceWord(voice, engines);
                        const state = blockedWord ?? (building ? 'Building' : null);
                        // One spoken name, the same in every browser: name, subtitle, then state.
                        const rowLabel = [voice.name, subtitle, isAppDefault ? 'app default' : null, state].filter(Boolean).join(', ');
                        return (
                            <li key={voice.id}>
                                <button
                                    type="button"
                                    className={`voice-row${isSelected ? ' voice-row--selected' : ''}`}
                                    aria-current={!selectMode && isSelected ? 'true' : undefined}
                                    aria-pressed={selectMode ? isSelected : undefined}
                                    data-testid={`voice-row-${voice.id}`}
                                    aria-label={rowLabel}
                                    onClick={() => (selectMode ? onToggleSelect(voice.id) : onSelect(voice.id))}
                                >
                                    {selectMode && (
                                        <span className={`voice-row__check${isSelected ? ' voice-row__check--on' : ''}`} aria-hidden="true" />
                                    )}
                                    <VoiceAvatar voiceId={voice.id} name={voice.name} hasImage={Boolean(meta?.image)} size="row" />
                                    <span className="voice-row__text">
                                        <span className="voice-row__name">{voice.name}</span>
                                        <span className="voice-row__sub">{subtitle}</span>
                                    </span>
                                    <span className="voice-row__trail">
                                        {isAppDefault && (
                                            <span className="voice-row__star" title="App default voice">
                                                <Star size={12} fill="currentColor" aria-hidden="true" />
                                            </span>
                                        )}
                                        {blockedWord ? (
                                            <StatusCapsule tone={blockedWord === 'Getting ready' ? 'neutral' : 'warning'}>{blockedWord}</StatusCapsule>
                                        ) : building ? (
                                            <StatusCapsule tone="neutral">Building</StatusCapsule>
                                        ) : null}
                                    </span>
                                </button>
                            </li>
                        );
                    })}
                </ul>
            )}
        </section>
    );
};

/** A round voice avatar: the uploaded icon, else the name's first letter. */
export const VoiceAvatar: React.FC<{ voiceId: string; name: string; hasImage: boolean; size: 'row' | 'header'; src?: string | null }> = ({
    voiceId,
    name,
    hasImage,
    size,
    src,
}) => {
    const url = src ?? (hasImage ? `/api/voices/${encodeURIComponent(voiceId)}/icon` : null);
    return (
        <span className={`voice-avatar voice-avatar--${size}`} aria-hidden="true">
            {url ? <img src={url} alt="" /> : (name.trim().charAt(0).toUpperCase() || '?')}
        </span>
    );
};
