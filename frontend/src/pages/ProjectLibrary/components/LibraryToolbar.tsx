import React from 'react';
import { LayoutGrid, List, Plus, Search } from 'lucide-react';
import { ToolbarActions } from '@/app/layout/ToolbarActions';

export type SortOption = 'updated-desc' | 'created-desc' | 'series-asc' | 'title-asc' | 'title-desc';
export type StatusFilter = 'all' | 'in-progress';
export type ViewMode = 'grid' | 'list';

const SORT_OPTIONS: { value: SortOption; label: string }[] = [
    { value: 'updated-desc', label: 'Recent' },
    { value: 'created-desc', label: 'Date added' },
    { value: 'series-asc', label: 'Series' },
    { value: 'title-asc', label: 'Title' },
    { value: 'title-desc', label: 'Title, Z to A' },
];

interface LibraryToolbarProps {
    viewMode: ViewMode;
    onViewModeChange: (mode: ViewMode) => void;
    sortOption: SortOption;
    onSortOptionChange: (option: SortOption) => void;
    statusFilter: StatusFilter;
    onStatusFilterChange: (filter: StatusFilter) => void;
    searchQuery: string;
    onSearchQueryChange: (query: string) => void;
    onNewBook: () => void;
}

/**
 * The Library's one toolbar row (M2, #536): view, sort, the In progress
 * filter, search and New book. It sits in the window toolbar beside the
 * "Library" title on desktop and on its own row at phone width.
 */
export const LibraryToolbar: React.FC<LibraryToolbarProps> = ({
    viewMode,
    onViewModeChange,
    sortOption,
    onSortOptionChange,
    statusFilter,
    onStatusFilterChange,
    searchQuery,
    onSearchQueryChange,
    onNewBook,
}) => (
    <ToolbarActions label="Library controls">
        <div className="library-toolbar__segmented" role="group" aria-label="View">
            <button
                type="button"
                className={`library-toolbar__segment${viewMode === 'grid' ? ' library-toolbar__segment--selected' : ''}`}
                aria-pressed={viewMode === 'grid'}
                aria-label="Grid view"
                title="Grid view"
                onClick={() => onViewModeChange('grid')}
            >
                <LayoutGrid size={15} aria-hidden="true" />
            </button>
            <button
                type="button"
                className={`library-toolbar__segment${viewMode === 'list' ? ' library-toolbar__segment--selected' : ''}`}
                aria-pressed={viewMode === 'list'}
                aria-label="List view"
                title="List view"
                onClick={() => onViewModeChange('list')}
            >
                <List size={15} aria-hidden="true" />
            </button>
        </div>

        <label className="library-toolbar__sort">
            <span className="library-toolbar__sort-prefix" aria-hidden="true">Sort:</span>
            <select
                aria-label="Sort books"
                value={sortOption}
                onChange={(event) => onSortOptionChange(event.target.value as SortOption)}
            >
                {SORT_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                ))}
            </select>
        </label>

        <button
            type="button"
            className="library-toolbar__filter"
            aria-pressed={statusFilter === 'in-progress'}
            onClick={() => onStatusFilterChange(statusFilter === 'in-progress' ? 'all' : 'in-progress')}
        >
            In progress
        </button>

        <div className="library-toolbar__search">
            <Search size={14} aria-hidden="true" className="library-toolbar__search-icon" />
            <input
                type="search"
                aria-label="Search books"
                placeholder="Search"
                value={searchQuery}
                onChange={(event) => onSearchQueryChange(event.target.value)}
            />
        </div>

        <button type="button" className="btn-primary library-toolbar__new" onClick={onNewBook}>
            <Plus size={15} strokeWidth={2.5} aria-hidden="true" /> New book
        </button>
    </ToolbarActions>
);
