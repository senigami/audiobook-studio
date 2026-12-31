/**
 * VoiceList (M4, #547): rows with name, subtitle and trailing capsule; one
 * Filter menu with plain borders; empty states.
 */
import { render, screen, fireEvent, within } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { VoiceList, voiceRowSubtitle, type VoiceListFilters } from '@/pages/Voices/components/VoiceList';
import type { VoiceGroup } from '@/hooks/useVoicesData';
import type { TtsEngine, VoiceMetadata } from '@/types';

const engines = [{ engine_id: 'xtts', display_name: 'XTTS', enabled: true, status: 'ready' }] as unknown as TtsEngine[];

const profile = (name: string, extra: object = {}) =>
    ({ name, wav_count: 1, speed: 1, is_default: false, preview_url: null, engine: 'xtts', ...extra }) as any;

const aria: VoiceGroup = { id: 'a', name: 'Aria', canSpeak: true, profiles: [profile('Aria', { is_default: true }), profile('Aria - Warm')] };
const bram: VoiceGroup = { id: 'b', name: 'Bram', canSpeak: false, profiles: [profile('Bram')] };
const meta = new Map<string, VoiceMetadata>([['a', { id: 'a', name: 'Aria', is_untagged: false, attributes: { class: 'human' } }]]);

function filters(overrides: Partial<VoiceListFilters> = {}): VoiceListFilters {
    return {
        engineFilter: 'all', setEngineFilter: vi.fn(),
        engineFilterOptions: [{ key: 'all', label: 'All (2)' }, { key: 'xtts', label: 'XTTS (1)' }, { key: 'disabled', label: 'Engine off (1)' }],
        classFilter: [], setClassFilter: vi.fn(), classOptions: [{ id: 'human', label: 'Human' }],
        genderFilter: [], setGenderFilter: vi.fn(), genderOptions: [],
        ageFilter: [], setAgeFilter: vi.fn(), ageOptions: [],
        tagFilter: [], setTagFilter: vi.fn(), tagOptions: [],
        ...overrides,
    };
}

function renderList(overrides: Record<string, unknown> = {}) {
    const props = {
        voiceCount: 2, voices: [aria, bram], selectedId: 'a', onSelect: vi.fn(), engines,
        voiceMetadataMap: meta, buildingProfiles: {}, searchQuery: '', setSearchQuery: vi.fn(),
        filters: filters(), onCreateClick: vi.fn(), selectMode: false, selectedIds: new Set<string>(),
        onToggleSelect: vi.fn(), onBulkDelete: vi.fn(), onBulkExport: vi.fn(),
        ...overrides,
    };
    render(<VoiceList {...(props as any)} />);
    return props;
}

describe('voiceRowSubtitle', () => {
    it('reads class, engine and variant count', () => {
        expect(voiceRowSubtitle(aria, meta.get('a'), engines)).toBe('Human · XTTS · 2 variants');
        expect(voiceRowSubtitle(bram, undefined, engines)).toBe('XTTS');
    });
});

describe('VoiceList', () => {
    it('a row reads name, subtitle and state; the app default carries a star and a voice that cannot speak an "Engine off" capsule', () => {
        renderList({ engines: [{ ...engines[0], enabled: false }] });
        const ariaRow = screen.getByRole('button', { name: 'Aria, Human · XTTS · 2 variants, app default' });
        expect(ariaRow).toHaveAttribute('aria-current', 'true');
        const bramRow = screen.getByRole('button', { name: 'Bram, XTTS, Engine off' });
        expect(within(bramRow).getByText('Engine off')).toBeInTheDocument();
    });

    it('choosing a row selects that voice', () => {
        const props = renderList();
        fireEvent.click(screen.getByRole('button', { name: /^Bram,/ }));
        expect(props.onSelect).toHaveBeenCalledWith('b');
    });

    it('a building voice shows a Building capsule', () => {
        renderList({ buildingProfiles: { 'Aria - Warm': true } });
        expect(within(screen.getByRole('button', { name: /^Aria,/ })).getByText('Building')).toBeInTheDocument();
    });

    it('Filter opens one panel with the engine menu and facets, shows how many apply, and clears them', () => {
        const f = filters({ engineFilter: 'disabled', classFilter: ['human'] });
        renderList({ filters: f });
        const button = screen.getByRole('button', { name: 'Filter (2)' });
        expect(button).toHaveAttribute('aria-expanded', 'false');
        fireEvent.click(button);
        expect(button).toHaveAttribute('aria-expanded', 'true');
        const panel = screen.getByRole('group', { name: 'Filters' });
        fireEvent.change(within(panel).getByRole('combobox', { name: 'Engine' }), { target: { value: 'xtts' } });
        expect(f.setEngineFilter).toHaveBeenCalledWith('xtts');
        // A facet with no values offered is left out.
        expect(within(panel).queryByTestId('gender-facet-filter')).toBeNull();
        fireEvent.click(within(panel).getByRole('button', { name: 'Clear filters' }));
        expect(f.setEngineFilter).toHaveBeenCalledWith('all');
        expect(f.setClassFilter).toHaveBeenCalledWith([]);
    });

    it('with no voices at all, offers New voice', () => {
        const props = renderList({ voiceCount: 0, voices: [] });
        expect(screen.getByText('No voices yet')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'New voice' }));
        expect(props.onCreateClick).toHaveBeenCalled();
    });

    it('with voices but no matches, says so', () => {
        renderList({ voices: [] });
        expect(screen.getByText('No matches')).toBeInTheDocument();
    });

    it('in select mode a row toggles instead of opening, and the bulk bar counts the selection', () => {
        const props = renderList({ selectMode: true, selectedIds: new Set(['a']) });
        expect(screen.getByRole('button', { name: /^Aria,/ })).toHaveAttribute('aria-pressed', 'true');
        fireEvent.click(screen.getByRole('button', { name: /^Bram,/ }));
        expect(props.onToggleSelect).toHaveBeenCalledWith('b');
        expect(props.onSelect).not.toHaveBeenCalled();
        expect(screen.getByText('1 selected')).toBeInTheDocument();
    });
});
