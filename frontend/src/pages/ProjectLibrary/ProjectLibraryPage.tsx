import React, { useRef } from 'react';
import { Plus, Book, ImageIcon, Loader2, ChevronRight, Check, Search } from 'lucide-react';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import { useProjectLibrary } from '@/hooks/useProjectLibrary';
import { ConfirmModal } from '@/components/overlays/ConfirmModal';
import { NewBookTemplateField } from '@/pages/ProjectLibrary/components/NewBookTemplateField';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { LibraryToolbar } from './components/LibraryToolbar';
import { LibraryBookCard } from './components/LibraryBookCard';
import { ProjectListView } from './components/ProjectListView';
import { LibraryBookmarksPanel } from './components/LibraryBookmarksPanel';
import { LibraryContinueSection } from './components/LibraryContinueSection';
import type { SpeakerProfile } from '@/types';
import './ProjectLibraryPage.css';

interface ProjectLibraryProps {
    onSelectProject?: (projectId: string) => void;
    /** Voices the app already loaded; "Pick a voice" is done once one is ready. */
    speakerProfiles?: SpeakerProfile[];
    onOpenVoices?: () => void;
}

export const ProjectLibrary: React.FC<ProjectLibraryProps> = ({ onSelectProject, speakerProfiles = [], onOpenVoices }) => {
    const {
        projects,
        loading,
        showModal,
        setShowModal,
        title,
        setTitle,
        series,
        setSeries,
        seriesPosition,
        setSeriesPosition,
        setSeriesPositionTouched,
        author,
        setAuthor,
        coverPreview,
        submitting,
        isDragging,
        fileInputRef,
        hoveredProjectId,
        setHoveredProjectId,
        deleteModal,
        setDeleteModal,
        handleCoverChange,
        handleDragOver,
        handleDragLeave,
        handleDrop,
        handleCreateProject,
        handleDeleteClick,
        handleOpenProjectDetails,
        confirmDelete,
        viewMode,
        setViewMode,
        sortOption,
        setSortOption,
        statusFilter,
        setStatusFilter,
        searchQuery,
        setSearchQuery,
        filteredProjects,
        existingSeries,
        templates,
        templateId,
        chooseTemplate
    } = useProjectLibrary(onSelectProject);

    const prefersReducedMotion = useReducedMotion();

    // Both "Create Project" render sites below (empty-state and populated-state)
    // share this single state/ref pair since they're mutually exclusive.
    const createProjectDialogRef = useRef<HTMLDivElement>(null);
    useFocusTrap(createProjectDialogRef, showModal, () => setShowModal(false));

    const formatDate = (timestamp: number) => {
        return new Date(timestamp * 1000).toLocaleDateString(undefined, {
            year: 'numeric', month: 'short', day: 'numeric'
        });
    };

    if (loading) {
        return (
            <div className="project-library-loading">
                <Loader2 className="animate-spin" size={32} color="var(--action-primary)" />
            </div>
        );
    }

    const hasReadyVoice = speakerProfiles.some(v => v.is_ready === true);

    // When the library is empty, render only a centered empty state with one CTA
    if (projects.length === 0) {
        return (
            <div className="project-library-empty-page">
                <h1 className="project-library-visually-hidden-heading">
                    Library
                </h1>
                <div className="project-library-empty-content">
                    <Book size={56} className="project-library-empty-icon" />
                    <div className="project-library-empty-copy">
                        <p className="project-library-empty-title">No books yet</p>
                        <p className="project-library-empty-subtitle">Create a book to start turning text into audio.</p>
                    </div>
                    <button
                        onClick={() => setShowModal(true)}
                        className="btn-primary project-library-empty-cta"
                    >
                        <Plus size={20} strokeWidth={2.5} /> New book
                    </button>

                    <section className="project-library-checklist" aria-labelledby="project-library-checklist-title">
                        <h2 id="project-library-checklist-title" className="project-library-checklist-title">Get started</h2>
                        <ol className="project-library-checklist-list">
                            {hasReadyVoice ? (
                                <li className="project-library-checklist-row">
                                    <span className="project-library-checklist-step project-library-checklist-step--done" aria-hidden="true"><Check size={14} /></span>
                                    <span className="project-library-checklist-text">
                                        <span className="project-library-checklist-name">Pick a voice</span>
                                        <span className="project-library-checklist-sub">A voice is ready to use</span>
                                    </span>
                                    <span className="project-library-checklist-capsule project-library-checklist-capsule--done">Done</span>
                                </li>
                            ) : (
                                <li className="project-library-checklist-row">
                                    <span className="project-library-checklist-step" aria-hidden="true">1</span>
                                    <button type="button" className="project-library-checklist-action" onClick={() => onOpenVoices?.()}>
                                        <span className="project-library-checklist-text">
                                            <span className="project-library-checklist-name">Pick a voice</span>
                                            <span className="project-library-checklist-sub">Open Voices and get one ready</span>
                                        </span>
                                        <ChevronRight size={18} aria-hidden="true" />
                                    </button>
                                </li>
                            )}
                            <li className="project-library-checklist-row">
                                <span className="project-library-checklist-step" aria-hidden="true">2</span>
                                <button
                                    type="button"
                                    className="project-library-checklist-action"
                                    onClick={() => setShowModal(true)}
                                >
                                    <span className="project-library-checklist-text">
                                        <span className="project-library-checklist-name">Add a manuscript</span>
                                        <span className="project-library-checklist-sub">Drop a .docx, .txt or .md file</span>
                                    </span>
                                    <ChevronRight size={18} aria-hidden="true" />
                                </button>
                            </li>
                            <li className="project-library-checklist-row">
                                <span className="project-library-checklist-step" aria-hidden="true">3</span>
                                <span className="project-library-checklist-text">
                                    <span className="project-library-checklist-name">Render your first chapter</span>
                                    <span className="project-library-checklist-sub">Listen to it in the chapter view</span>
                                </span>
                                <span className="project-library-checklist-capsule">Later</span>
                            </li>
                        </ol>
                    </section>
                </div>

                {/* Create Project Modal */}
                {showModal && (
                    <div className="project-library-modal-backdrop">
                        <motion.div
                            ref={createProjectDialogRef}
                            role="dialog"
                            aria-modal="true"
                            aria-labelledby="new-book-title"
                            initial={{ opacity: 0, scale: 0.95 }}
                            animate={{ opacity: 1, scale: 1 }}
                            exit={{ opacity: 0, scale: 0.95 }}
                            className="project-library-modal-panel"
                        >
                            <h3 id="new-book-title" className="project-library-modal-heading">New book</h3>
                            <form onSubmit={handleCreateProject} className="project-library-modal-form">
                                <div className="project-library-form-row">
                                    <div
                                        onClick={() => fileInputRef.current?.click()}
                                        onDragOver={handleDragOver}
                                        onDragLeave={handleDragLeave}
                                        onDrop={handleDrop}
                                        className="hover-lift project-library-cover-dropzone"
                                        style={{
                                            border: isDragging ? '2px solid var(--action-primary)' : '2px dashed var(--border)',
                                            background: isDragging ? 'var(--accent-glow)' : 'var(--surface)'
                                        }}
                                    >
                                        {coverPreview ? (
                                            <div className="project-library-cover-preview">
                                                <img src={coverPreview} className="project-library-cover-preview-img" alt="Cover Preview" />
                                            </div>
                                        ) : (
                                            <div className="project-library-cover-placeholder">
                                                <ImageIcon size={24} className="project-library-cover-icon" style={{ opacity: isDragging ? 1 : 0.5, color: isDragging ? 'var(--action-primary)' : 'inherit' }} />
                                                <p className="project-library-cover-label" style={{ color: isDragging ? 'var(--action-primary)' : 'var(--text-muted)' }}>
                                                    {isDragging ? 'Drop Image' : 'Add Cover'}
                                                </p>
                                            </div>
                                        )}
                                    </div>
                                    <input type="file" ref={fileInputRef} onChange={handleCoverChange} accept="image/*" className="project-library-hidden-input" />
                                    <div className="project-library-form-fields">
                                        <NewBookTemplateField templates={templates} value={templateId} onChange={chooseTemplate} />
                                        <div>
                                            <label htmlFor="new-book-name" className="label-uppercase-sm">Title *</label>
                                            <input id="new-book-name"
                                                autoFocus
                                                required
                                                value={title}
                                                onChange={e => setTitle(e.target.value)}
                                                placeholder="Book title"
                                                className="project-library-form-input"
                                            />
                                        </div>
                                        <div>
                                            <label htmlFor="new-book-author" className="label-uppercase-sm">Author</label>
                                            <input id="new-book-author" value={author} onChange={e => setAuthor(e.target.value)} placeholder="Optional" className="project-library-form-input" />
                                        </div>
                                        <div>
                                            <label htmlFor="new-book-series" className="label-uppercase-sm">Series</label>
                                            <input id="new-book-series"
                                                value={series}
                                                onChange={e => setSeries(e.target.value)}
                                                list="project-series-suggestions"
                                                placeholder="Optional"
                                                className="project-library-form-input"
                                            />
                                            <datalist id="project-series-suggestions">
                                                {existingSeries.map((item) => <option key={item} value={item} />)}
                                            </datalist>
                                        </div>
                                        <div>
                                            <label htmlFor="new-book-series-position" className="label-uppercase-sm">Series position</label>
                                            <input id="new-book-series-position"
                                                value={seriesPosition}
                                                onChange={e => { setSeriesPositionTouched(true); setSeriesPosition(e.target.value); }}
                                                placeholder={series ? (seriesPosition ? `Suggested ${seriesPosition}` : 'Optional') : 'Optional'}
                                                inputMode="numeric"
                                                className="project-library-form-input"
                                            />
                                        </div>
                                    </div>
                                </div>
                                <div className="project-library-modal-actions">
                                    <button type="button" onClick={() => setShowModal(false)} className="btn-ghost project-library-btn-cancel">Cancel</button>
                                    <button disabled={submitting || !title} type="submit" className="btn-primary project-library-btn-submit">
                                        {submitting ? <Loader2 className="animate-spin" size={16} /> : 'Create'}
                                    </button>
                                </div>
                            </form>
                        </motion.div>
                    </div>
                )}

                <ConfirmModal
                    isOpen={deleteModal.isOpen}
                    title="Delete book?"
                    message=""
                    projectName={deleteModal.projectName || ''}
                    confirmText="Delete"
                    onConfirm={confirmDelete}
                    onCancel={() => setDeleteModal({ isOpen: false, projectId: null, projectName: null })}
                    isDestructive={true}
                />
            </div>
        );
    }

    return (
        <div className="project-library-page">
            <h1 className="project-library-visually-hidden-heading">
                Library
            </h1>
            <LibraryToolbar
                viewMode={viewMode}
                onViewModeChange={setViewMode}
                sortOption={sortOption}
                onSortOptionChange={setSortOption}
                statusFilter={statusFilter}
                onStatusFilterChange={setStatusFilter}
                searchQuery={searchQuery}
                onSearchQueryChange={setSearchQuery}
                onNewBook={() => setShowModal(true)}
            />

            <LibraryContinueSection
                projects={projects}
                onOpenProject={(id) => onSelectProject?.(id)}
            />

            <LibraryBookmarksPanel projects={projects} />

            <section className="library-all-books" aria-labelledby="library-all-books-heading">
                <h2 id="library-all-books-heading" className="library-section-heading">
                    {statusFilter === 'in-progress' ? 'In progress' : 'All books'}
                </h2>

                {filteredProjects.length === 0 ? (
                    <div className="project-library-no-results" role="status">
                        <Search size={32} className="project-library-no-results-icon" aria-hidden="true" />
                        <p className="project-library-no-results-title">No matching books</p>
                        <p className="project-library-no-results-copy">
                            {searchQuery.trim() ? `Nothing matches \u201c${searchQuery.trim()}\u201d.` : 'No books are in progress.'}
                        </p>
                    </div>
                ) : (
                    /* Grid/List swap fades only this container and is a quick
                       0.15s crossfade (2026-07-14 HIG review, item 10).
                       Reduced-motion users get an instant swap, no fade. */
                    <AnimatePresence initial={false}>
                        {viewMode === 'grid' ? (
                            <motion.div
                                key="grid"
                                initial={prefersReducedMotion ? false : { opacity: 0 }}
                                animate={{ opacity: 1 }}
                                exit={prefersReducedMotion ? undefined : { opacity: 0 }}
                                transition={{ duration: prefersReducedMotion ? 0 : 0.15 }}
                                className="project-library-grid"
                            >
                                {filteredProjects.map(project => (
                                    <LibraryBookCard
                                        key={project.id}
                                        project={project}
                                        isHovered={hoveredProjectId === project.id}
                                        onHover={setHoveredProjectId}
                                        onOpen={(id) => onSelectProject?.(id)}
                                        onOpenDetails={handleOpenProjectDetails}
                                        onDelete={handleDeleteClick}
                                    />
                                ))}
                            </motion.div>
                        ) : (
                            <motion.div
                                key="list"
                                initial={prefersReducedMotion ? false : { opacity: 0 }}
                                animate={{ opacity: 1 }}
                                exit={prefersReducedMotion ? undefined : { opacity: 0 }}
                                transition={{ duration: prefersReducedMotion ? 0 : 0.15 }}
                            >
                                <ProjectListView
                                    projects={filteredProjects}
                                    onSelect={(id) => onSelectProject?.(id)}
                                    onOpenDetails={handleOpenProjectDetails}
                                    onDelete={handleDeleteClick}
                                    formatDate={formatDate}
                                />
                            </motion.div>
                        )}
                    </AnimatePresence>
                )}
            </section>

            {/* Create Project Modal */}
            <AnimatePresence>
            {showModal && (
                <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="project-library-modal-backdrop"
                >
                    <motion.div
                        ref={createProjectDialogRef}
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="new-book-title"
                        initial={{ opacity: 0, scale: 0.95, y: 10 }}
                        animate={{ opacity: 1, scale: 1, y: 0 }}
                        exit={{ opacity: 0, scale: 0.95, y: 10 }}
                        transition={{ type: 'spring', damping: 25, stiffness: 300 }}
                        className="project-library-modal-panel"
                    >
                        <h3 id="new-book-title" className="project-library-modal-heading">New book</h3>
                        <form onSubmit={handleCreateProject} className="project-library-modal-form">
                            <div className="project-library-form-row">
                                <div
                                    onClick={() => fileInputRef.current?.click()}
                                    onDragOver={handleDragOver}
                                    onDragLeave={handleDragLeave}
                                    onDrop={handleDrop}
                                    className="hover-lift project-library-cover-dropzone"
                                    style={{
                                        border: isDragging ? '2px solid var(--action-primary)' : '2px dashed var(--border)',
                                        background: isDragging ? 'var(--accent-glow)' : 'var(--surface)'
                                    }}
                                >
                                    {coverPreview ? (
                                        <div className="project-library-cover-preview">
                                            <img src={coverPreview} className="project-library-cover-preview-img" alt="Cover Preview" />
                                            {isDragging && (
                                                <div className="project-library-cover-drag-overlay">
                                                    <ImageIcon size={32} color="white" />
                                                </div>
                                            )}
                                        </div>
                                    ) : (
                                        <div className="project-library-cover-placeholder">
                                            <ImageIcon size={24} className="project-library-cover-icon" style={{ opacity: isDragging ? 1 : 0.5, color: isDragging ? 'var(--action-primary)' : 'inherit' }} />
                                            <p className="project-library-cover-label" style={{ color: isDragging ? 'var(--action-primary)' : 'var(--text-muted)' }}>
                                                {isDragging ? 'Drop Image' : 'Add Cover'}
                                            </p>
                                        </div>
                                    )}
                                </div>
                                <input type="file" ref={fileInputRef} onChange={handleCoverChange} accept="image/*" className="project-library-hidden-input" />

                                <div className="project-library-form-fields">
                                    <NewBookTemplateField templates={templates} value={templateId} onChange={chooseTemplate} />
                                    <div>
                                        <label htmlFor="new-book-name" className="label-uppercase-sm">Title *</label>
                                        <input id="new-book-name"
                                            autoFocus
                                            required
                                            value={title}
                                            onChange={e => setTitle(e.target.value)}
                                            placeholder="Book title"
                                            className="project-library-form-input project-library-form-input--no-outline"
                                        />
                                    </div>
                                    <div>
                                        <label htmlFor="new-book-author" className="label-uppercase-sm">Author</label>
                                        <input id="new-book-author"
                                            value={author}
                                            onChange={e => setAuthor(e.target.value)}
                                            placeholder="Optional"
                                            className="project-library-form-input project-library-form-input--no-outline"
                                        />
                                    </div>
                                    <div>
                                        <label htmlFor="new-book-series" className="label-uppercase-sm">Series</label>
                                        <input id="new-book-series"
                                            value={series}
                                            onChange={e => setSeries(e.target.value)}
                                            list="project-series-suggestions"
                                            placeholder="Optional"
                                            className="project-library-form-input project-library-form-input--no-outline"
                                        />
                                        <datalist id="project-series-suggestions">
                                            {existingSeries.map((item) => <option key={item} value={item} />)}
                                        </datalist>
                                    </div>
                                    <div>
                                        <label htmlFor="new-book-series-position" className="label-uppercase-sm">Series position</label>
                                        <input id="new-book-series-position"
                                            value={seriesPosition}
                                            onChange={e => { setSeriesPositionTouched(true); setSeriesPosition(e.target.value); }}
                                            placeholder={series ? (seriesPosition ? `Suggested ${seriesPosition}` : 'Optional') : 'Optional'}
                                            inputMode="numeric"
                                            className="project-library-form-input project-library-form-input--no-outline"
                                        />
                                    </div>
                                </div>
                            </div>

                            <div className="project-library-modal-actions">
                                <button type="button" onClick={() => setShowModal(false)} className="btn-ghost project-library-btn-cancel">
                                    Cancel
                                </button>
                                <button disabled={submitting || !title} type="submit" className="btn-primary project-library-btn-submit">
                                    {submitting ? <Loader2 className="animate-spin" size={16} /> : 'Create'}
                                </button>
                            </div>
                        </form>
                    </motion.div>
                </motion.div>
            )}
            </AnimatePresence>

            <ConfirmModal
                isOpen={deleteModal.isOpen}
                title="Delete book?"
                message=""
                projectName={deleteModal.projectName || ''}
                confirmText="Delete"
                onConfirm={confirmDelete}
                onCancel={() => setDeleteModal({ isOpen: false, projectId: null, projectName: null })}
                isDestructive={true}
            />
        </div>
    );
};
