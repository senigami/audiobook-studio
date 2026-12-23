/**
 * VoicesTabHeader.test.tsx — R5-T4, updated for task 005 (MultiSelect facet filters)
 * Tests: toolbar buttons (wide/compact), tab pills render, Discover tab shows placeholder
 * (no network call), CLASS/GENDER/AGE/TAGS render as MultiSelects with array-based
 * (OR-within-facet) onChange callbacks.
 */
import React from 'react';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { describe, expect, it, beforeEach, vi } from 'vitest';
import { VoicesTabHeader } from '@/pages/Voices/components/VoicesTabHeader';
import { DiscoverPlaceholder } from '@/pages/Voices/components/DiscoverPlaceholder';

describe('VoicesTabHeader', () => {
    const setViewportWidth = (width: number) => {
        Object.defineProperty(window, 'innerWidth', {
            configurable: true,
            writable: true,
            value: width,
        });
        window.dispatchEvent(new Event('resize'));
    };

    const baseProps = {
        searchQuery: '',
        setSearchQuery: () => undefined,
        engineFilter: 'all' as const,
        setEngineFilter: () => undefined,
        engineFilterOptions: [
            { key: 'all' as const, label: 'All (2)' },
            { key: 'disabled' as const, label: 'Disabled (0)' },
        ],
        isImportingVoice: false,
        exportVoiceDisabled: false,
        importInputRef: React.createRef<HTMLInputElement>(),
        onImportClick: () => undefined,
        onExportClick: () => undefined,
        onCreateClick: () => undefined,
        onGuideClick: () => undefined,
    };

    beforeEach(() => {
        setViewportWidth(1200);
    });

    it('collapses toolbar buttons to icons on compact screens', () => {
        setViewportWidth(800);

        render(<VoicesTabHeader {...baseProps} />);

        expect(screen.getByRole('button', { name: 'Export Voice' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Import Voice' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'New Voice' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Recording Guide' })).toBeInTheDocument();

        expect(screen.queryByText('Export Voice')).not.toBeInTheDocument();
        expect(screen.queryByText('Import Voice')).not.toBeInTheDocument();
        expect(screen.queryByText('New Voice')).not.toBeInTheDocument();
        expect(screen.queryByText('Recording Guide')).not.toBeInTheDocument();
    });

    // ---------------------------------------------------------------------------
    // Tab pills — R5-T4
    // ---------------------------------------------------------------------------

    it('puts the tab pills inside a labelled tablist', () => {
        render(<VoicesTabHeader {...baseProps} />);
        const tablist = screen.getByRole('tablist', { name: 'Voice library' });
        expect(within(tablist).getAllByRole('tab')).toHaveLength(2);
    });

    it('clicking Discover tab calls onTabChange with "discover"', () => {
        const onTabChange = vi.fn();
        render(<VoicesTabHeader {...baseProps} onTabChange={onTabChange} />);
        fireEvent.click(screen.getByRole('tab', { name: '🤗 Discover' }));
        expect(onTabChange).toHaveBeenCalledWith('discover');
    });

    it('when activeTab is "discover", Discover tab shows as selected', () => {
        render(<VoicesTabHeader {...baseProps} activeTab="discover" />);
        expect(screen.getByRole('tab', { name: '🤗 Discover' })).toHaveAttribute('aria-selected', 'true');
        expect(screen.getByRole('tab', { name: 'My Voices' })).toHaveAttribute('aria-selected', 'false');
    });

    it('hides search/facet row when Discover tab is active', () => {
        render(<VoicesTabHeader {...baseProps} activeTab="discover" classOptions={[{ id: 'human', label: 'Human' }]} />);
        // CLASS MultiSelect trigger should not appear in discover tab
        expect(screen.queryByRole('combobox', { name: 'CLASS' })).not.toBeInTheDocument();
    });

    // ---------------------------------------------------------------------------
    // Facet MultiSelects — array-based state, OR-within-facet (task 005)
    // ---------------------------------------------------------------------------

    it('selecting a class option calls setClassFilter with the option id appended (OR-within-facet)', async () => {
        const setClassFilter = vi.fn();
        render(
            <VoicesTabHeader
                {...baseProps}
                classFilter={['synthetic']}
                classOptions={[{ id: 'human', label: 'Human' }, { id: 'synthetic', label: 'Synthetic / AI' }]}
                setClassFilter={setClassFilter}
            />,
        );
        // The MultiSelect trigger is a role="combobox" element; the chips' remove
        // controls are separate real <button>s, so the combobox role uniquely
        // identifies the trigger regardless of the current selection label.
        const trigger = screen.getByTestId('class-facet-filter').querySelector('[role="combobox"]');
        fireEvent.click(trigger as HTMLElement);
        fireEvent.click(await screen.findByRole('option', { name: 'Human' }));
        expect(setClassFilter).toHaveBeenCalledWith(['synthetic', 'human']);
    });

    it('deselecting an already-selected class option calls setClassFilter with it removed', () => {
        const setClassFilter = vi.fn();
        render(
            <VoicesTabHeader
                {...baseProps}
                classFilter={['human']}
                classOptions={[{ id: 'human', label: 'Human' }]}
                setClassFilter={setClassFilter}
            />,
        );
        // Selected options render as removable chips on the trigger itself
        fireEvent.click(screen.getByRole('button', { name: 'Remove Human' }));
        expect(setClassFilter).toHaveBeenCalledWith([]);
    });

    it('selecting a gender option calls setGenderFilter', async () => {
        const setGenderFilter = vi.fn();
        render(
            <VoicesTabHeader
                {...baseProps}
                genderOptions={[{ id: 'feminine', label: 'Feminine' }]}
                setGenderFilter={setGenderFilter}
            />,
        );
        fireEvent.click(screen.getByRole('combobox', { name: 'GENDER' }));
        fireEvent.click(await screen.findByRole('option', { name: 'Feminine' }));
        expect(setGenderFilter).toHaveBeenCalledWith(['feminine']);
    });

    it('selecting an age option calls setAgeFilter', async () => {
        const setAgeFilter = vi.fn();
        render(
            <VoicesTabHeader
                {...baseProps}
                ageOptions={[{ id: 'adult', label: 'Adult' }]}
                setAgeFilter={setAgeFilter}
            />,
        );
        fireEvent.click(screen.getByRole('combobox', { name: 'AGE' }));
        fireEvent.click(await screen.findByRole('option', { name: 'Adult' }));
        expect(setAgeFilter).toHaveBeenCalledWith(['adult']);
    });

    // ---------------------------------------------------------------------------
    // Free-form tag filter — separate MultiSelect, visually distinguished by a
    // divider from the three fixed-vocabulary facets (task 005)
    // ---------------------------------------------------------------------------

    it('selecting a tag option calls setTagFilter', async () => {
        const setTagFilter = vi.fn();
        render(
            <VoicesTabHeader
                {...baseProps}
                tagOptions={[{ id: 'raspy', label: 'raspy' }]}
                setTagFilter={setTagFilter}
            />,
        );
        fireEvent.click(screen.getByRole('combobox', { name: 'TAGS' }));
        fireEvent.click(await screen.findByRole('option', { name: 'raspy' }));
        expect(setTagFilter).toHaveBeenCalledWith(['raspy']);
    });

    // -----------------------------------------------------------------------
    // H-5 (design-critique follow-up): CLASS/GENDER/AGE selected chips tint to
    // their facet's pill hue; the free-form TAGS filter stays neutral/generic.
    // -----------------------------------------------------------------------
});

// ---------------------------------------------------------------------------
// DiscoverPlaceholder — no network calls, renders planned chip
// ---------------------------------------------------------------------------

