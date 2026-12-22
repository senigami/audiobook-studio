import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate, useParams, useLocation } from 'react-router-dom';
import { Plus, Zap, ArrowUpDown, Book } from 'lucide-react';
import { api } from '@/api';
import type {
  Project,
  Chapter,
  Job,
  Audiobook,
  SpeakerProfile,
  Settings,
  TtsEngine,
  Character,
} from '@/types';
import type { StudioShellState } from '@/app/navigation/model';

// Extracted Components
import { ProjectBreadcrumbs } from '@/pages/ProjectDetail/components/ProjectBreadcrumbs';
import { ProjectSubnav } from '@/pages/ProjectDetail/components/ProjectSubnav';
import { ProjectHeader } from '@/pages/ProjectDetail/components/ProjectHeader';
import { AssemblyProgress } from '@/pages/ProjectDetail/components/AssemblyProgress';
import { ChapterList } from '@/pages/ProjectDetail/components/ChapterList';
import { AddChapterModal, EditProjectModal, CoverImageModal } from '@/pages/ProjectDetail/components/ProjectModals';
import { CharactersTab } from '@/components/CharactersTab';
import { AssemblyPanel } from '@/pages/ProjectDetail/components/AssemblyPanel';
import { VoiceProfileSelect } from '@/pages/ChapterEditor/components/VoiceProfileSelect';
import { ProjectBackupsPanel } from '@/components/ProjectBackupsPanel';
import { ConfirmModal } from '@/components/overlays/ConfirmModal';

// Extracted Hooks
import { useProjectActions } from '@/hooks/useProjectActions';
import { buildVoiceOptions, getDefaultVoiceProfileName, getVoiceOptionLabel } from '@/utils/voiceProfiles';
import { pickRelevantJob } from '@/utils/jobSelection';
import { resolveVoiceEngineStatus, downloadBlob } from '@/utils/chapterEditorHelpers';
import { emitToast } from '@/utils/toast';
import { formatFileSize, formatLength, formatRelativeTime } from '@/utils/format';
interface ProjectViewProps {
  jobs: Record<string, Job>;
  speakerProfiles: SpeakerProfile[];
  speakers: import('@/types').Speaker[];
  settings?: Settings;
  engines?: TtsEngine[];
  refreshTrigger?: number;
  shellState?: StudioShellState;
  onOpenQueue?: () => void;
}

export const ProjectView: React.FC<ProjectViewProps> = ({
  jobs,
  speakerProfiles,
  speakers,
  settings,
  engines = [],
  refreshTrigger = 0,
  shellState,
  onOpenQueue
}) => {
  const { projectId: routeProjectId } = useParams() as { projectId?: string };
  const effectiveProjectId = routeProjectId || shellState?.navigation.activeProjectId || "";

  const navigate = useNavigate();
  const location = useLocation();

  const [project, setProject] = useState<Project | null>(null);
  const [allChapters, setChapters] = useState<Chapter[]>([]);
  const [characters, setCharacters] = useState<Character[]>([]);
  const [loading, setLoading] = useState(true);
  const [currentTab, setCurrentTab] = useState<'chapters' | 'characters' | 'assemblies' | 'backups'>('chapters');
  const [availableAudiobooks, setAvailableAudiobooks] = useState<Audiobook[]>([]);
  const [isAssemblyMode, setIsAssemblyMode] = useState(false);
  const [selectedChapters, setSelectedChapters] = useState<Set<string>>(new Set());
  const [selectedVoice, setSelectedVoice] = useState<string>('');
  const [hasResolvedInitialVoice, setHasResolvedInitialVoice] = useState(false);
  const [isExporting, setIsExporting] = useState<string | null>(null);
  const [windowWidth, setWindowWidth] = useState(typeof window !== 'undefined' ? window.innerWidth : 1200);

  useEffect(() => {
    const handleResize = () => setWindowWidth(window.innerWidth);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const showTooltips = windowWidth <= 1250;
  const anyEnginesEnabled = React.useMemo(
    () => (engines || []).length === 0 || (engines || []).some(e => e.enabled && e.status === 'ready'),
    [engines]
  );

  const pickLatestJob = React.useCallback((predicate: (job: Job) => boolean, includeDone = false) => {
    return pickRelevantJob(Object.values(jobs).filter(predicate), includeDone);
  }, [jobs]);

  // Modal visibility
  const [showAddModal, setShowAddModal] = useState(false);
  const [showEditProjectModal, setShowEditProjectModal] = useState(false);
  const [showCoverModal, setShowCoverModal] = useState(false);
  const [confirmConfig, setConfirmConfig] = useState<{
    title: string;
    message: string;
    onConfirm: () => void;
    isDestructive?: boolean;
    confirmText?: string;
  } | null>(null);

  useEffect(() => {
    if (!project || speakerProfiles.length === 0) return;

    const projectProfile = project.speaker_profile_name || '';

    if (selectedVoice !== projectProfile || !hasResolvedInitialVoice) {
      setSelectedVoice(projectProfile);
      setHasResolvedInitialVoice(true);
    }
  }, [project, speakerProfiles, selectedVoice, settings?.default_speaker_profile, hasResolvedInitialVoice]);

  const loadData = async (isTransition = false) => {
    if (!effectiveProjectId) return;
    if (isTransition) setLoading(true);
    try {
      const [projData, chapsData, charsData] = await Promise.all([
        api.fetchProject(effectiveProjectId),
        api.fetchChapters(effectiveProjectId),
        api.fetchCharacters(effectiveProjectId)
      ]);
      setProject(projData);
      setChapters(chapsData);
      setCharacters(charsData);
      try {
        const audiobooksData = await api.fetchProjectAudiobooks(effectiveProjectId);
        setAvailableAudiobooks(audiobooksData || []);
      } catch (err) { setAvailableAudiobooks([]); }
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  const {
    submitting,
    handleCreateChapter,
    handleUpdateProject,
    handleDeleteChapter,
    hiddenChapterIds,
    handleReorderChapters,
    handleQueueChapter,
    handleResetChapterAudio,
    handleQueueAllUnprocessed,
    handleAssembleProject,
    handleDeleteAudiobook,
    handleSaveBackup,
    handleDeleteBackup,
    handleUpdateBackupMetadata,
    handleUpdateAudiobookMetadata
  } = useProjectActions(effectiveProjectId, loadData, navigate, onOpenQueue);
  // Chapters waiting out their delete-undo window are hidden at once.
  const chapters = useMemo(() => allChapters.filter(c => !hiddenChapterIds.has(c.id)), [allChapters, hiddenChapterIds]);

  useEffect(() => {
    const isTransition = project?.id !== effectiveProjectId;
    if (isTransition) {
      setProject(null);
      setChapters([]);
    }
    loadData(isTransition);
  }, [effectiveProjectId, refreshTrigger]);

  // Sync currentTab with shellState or URL fallback
  useEffect(() => {
    const subnavId = shellState?.navigation.activeProjectSubnavId;
    if (subnavId) {
      if (subnavId === 'project-characters') {
        setCurrentTab('characters');
      } else if (subnavId === 'project-assemblies') {
        setCurrentTab('assemblies');
      } else if (subnavId === 'project-backups') {
        setCurrentTab('backups');
      } else {
        setCurrentTab('chapters');
      }
    } else {
      // Fallback for tests or non-shell usage
      const params = new URLSearchParams(location.search);
      const tab = params.get('tab');
      if (tab === 'characters') {
        setCurrentTab('characters');
      } else if (tab === 'assemblies') {
        setCurrentTab('assemblies');
      } else if (tab === 'backups') {
        setCurrentTab('backups');
      } else {
        setCurrentTab('chapters');
      }
    }
  }, [shellState?.navigation.activeProjectSubnavId, location.search]);


  const handleProjectVoiceChange = async (voice: string) => {
    const previousVoice = selectedVoice;
    const previousProjectVoice = project?.speaker_profile_name ?? null;
    setHasResolvedInitialVoice(true);
    setSelectedVoice(voice);
    setProject(prev => prev ? { ...prev, speaker_profile_name: voice || null } : prev);
    try {
      await api.updateProject(effectiveProjectId, { speaker_profile_name: voice || null });
    } catch (e) {
      console.error(e);
      setSelectedVoice(previousVoice);
      setProject(prev => prev ? { ...prev, speaker_profile_name: previousProjectVoice } : prev);
    }
  };

  const mergedVoices = React.useMemo(
    () => buildVoiceOptions(speakerProfiles || [], speakers || [], engines, characters),
    [speakerProfiles, speakers, engines, characters]
  );
  const effectiveProjectVoice = React.useMemo(() => {
    return selectedVoice
      || project?.speaker_profile_name
      || settings?.default_speaker_profile
      || getDefaultVoiceProfileName(speakerProfiles, engines)
      || '';
  }, [selectedVoice, project?.speaker_profile_name, settings?.default_speaker_profile, speakerProfiles, engines]);
  const projectVoiceStatus = React.useMemo(() => {
    return resolveVoiceEngineStatus(effectiveProjectVoice, engines || [], speakerProfiles || []);
  }, [effectiveProjectVoice, engines, speakerProfiles]);
  const projectDefaultVoiceLabel = React.useMemo(() => {
    const fallbackVoiceLabel = getVoiceOptionLabel(effectiveProjectVoice, speakerProfiles, speakers, engines, characters);
    return fallbackVoiceLabel ? `Default Speaker (${fallbackVoiceLabel})` : 'Default Speaker';
  }, [effectiveProjectVoice, speakerProfiles, speakers, engines, characters]);

  if (loading) return <div style={{ padding: '2rem' }}>Loading project...</div>;
  if (!project) return <div style={{ padding: '2rem' }}>Project not found.</div>;

  const totalRuntime = (Array.isArray(chapters) ? chapters : []).reduce((acc, c) => acc + (c.audio_status === 'done' ? (c.audio_length_seconds || 0) : 0), 0);

  const profile = speakerProfiles.find(p => p.name === effectiveProjectVoice);
  const engineId = profile?.engine || settings?.default_engine || '';
  const targetEngine = engines.find(e => e.engine_id === engineId);
  const calibratedCps = targetEngine?.calibrated_cps;

  let totalPredicted: number | null = null;
  if (calibratedCps && calibratedCps > 0) {
    totalPredicted = (Array.isArray(chapters) ? chapters : []).reduce((acc, c) => {
      if (c.audio_status === 'done') {
        return acc + (c.audio_length_seconds || 0);
      } else {
        return acc + (c.char_count / calibratedCps);
      }
    }, 0);
  }

  const hasUnrendered = (Array.isArray(chapters) ? chapters : []).some(c => c.audio_status !== 'done');

  return (
    <div
      className="project-view-root animate-in"
      style={{
        display: 'flex',
        flexDirection: 'column',
        minHeight: 'none',
        height: 'auto',
        overflow: 'visible',
        marginTop: '-3rem', // Align breadcrumb strip to top of Layout padding
        position: 'relative'
      }}
    >
      <ProjectBreadcrumbs
        projectId={effectiveProjectId}
        projectTitle={project.name}
        chapters={chapters}
        onNavigateChapter={(id) => navigate(`/chapter/${id}`)}
      />

      <div
        className="project-view-content"
        style={{
          display: 'flex',
          flexDirection: 'column',
          flex: 'none',
          minHeight: 0,
          minWidth: 0,
          padding: 'clamp(0px, 4vw, 2.5rem)',
          paddingTop: 0,
          paddingBottom: '4rem',
          gap: '1.5rem'
        }}
      >
        <ProjectHeader
          project={project}
          totalRuntime={totalRuntime}
          totalPredicted={totalPredicted}
          hasUnrendered={hasUnrendered}
          onEditMetadata={() => setShowEditProjectModal(true)}
          onShowCover={() => setShowCoverModal(true)}
          formatLength={formatLength}
        />

        {!projectVoiceStatus.enabled && projectVoiceStatus.message && (
          <div style={{
            margin: '0.5rem 0',
            padding: '1rem',
            background: 'var(--error-tint-bg)',
            border: '1px solid var(--error-tint-border)',
            borderRadius: '8px',
            color: 'var(--text-primary)',
            fontSize: '0.875rem',
            display: 'flex',
            alignItems: 'center',
            gap: '0.75rem',
            boxShadow: 'var(--shadow-sm)',
          }}>
            <span style={{ fontSize: '1.25rem' }}>⚠️</span>
            <div style={{ flex: 1 }}>
              <strong style={{ display: 'block', marginBottom: '0.25rem', color: 'var(--error)' }}>Project Default Voice Engine Unavailable</strong>
              <span>{projectVoiceStatus.message}</span>
            </div>
          </div>
        )}

          <>
            <AssemblyProgress
              project={project}
              activeAssemblyJob={pickLatestJob(j => j.engine === 'audiobook' && j.project_id === effectiveProjectId, false)}
              finishedAssemblyJob={pickLatestJob(j => j.engine === 'audiobook' && j.project_id === effectiveProjectId, true)}
            />

            <ProjectSubnav
              items={shellState?.projectSubnav || [
                { id: 'project-chapters', label: 'Chapters', href: `/project/${effectiveProjectId}` },
                { id: 'project-assemblies', label: 'Assemblies', href: `/project/${effectiveProjectId}?tab=assemblies` },
                { id: 'project-backups', label: 'Backups', href: `/project/${effectiveProjectId}?tab=backups` },
                { id: 'project-characters', label: 'Characters', href: `/project/${effectiveProjectId}?tab=characters` },
              ]}
              activeId={shellState?.navigation.activeProjectSubnavId || (
                currentTab === 'characters' ? 'project-characters' :
                currentTab === 'assemblies' ? 'project-assemblies' :
                currentTab === 'backups' ? 'project-backups' :
                'project-chapters'
              )}
            />

            {currentTab === 'characters' ? (
              <CharactersTab projectId={effectiveProjectId} speakers={speakers} speakerProfiles={speakerProfiles} engines={engines} />
            ) : currentTab === 'assemblies' ? (
              <AssemblyPanel
                availableAudiobooks={availableAudiobooks}
                onStartAssembly={() => {
                  setCurrentTab('chapters');
                  setSelectedChapters(new Set(chapters.filter(c => c.audio_status === 'done').map(c => c.id)));
                  setIsAssemblyMode(true);
                  navigate(`/project/${effectiveProjectId}`);
                }}
                onDeleteAudiobook={handleDeleteAudiobook}
                onUpdateMetadata={handleUpdateAudiobookMetadata}
                formatLength={formatLength}
                formatFileSize={formatFileSize}
                formatRelativeTime={formatRelativeTime}
              />
            ) : currentTab === 'backups' ? (
              <ProjectBackupsPanel
                projectId={effectiveProjectId}
                onSaveBackup={handleSaveBackup}
                onDeleteBackup={handleDeleteBackup}
                onUpdateMetadata={handleUpdateBackupMetadata}
                submitting={submitting}
              />
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', borderBottom: '1px solid var(--border)', paddingBottom: '0.5rem' }}>
                  <h3 style={{ fontSize: '1.25rem', fontWeight: 600 }}>{isAssemblyMode ? 'Select Chapters for Assembly' : `${chapters.length} Chapter${chapters.length === 1 ? '' : 's'}`}</h3>
                  <div className="project-action-bar" style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap' }}>
                    {isAssemblyMode ? (
                      <>
                        <button onClick={() => setIsAssemblyMode(false)} className="btn-ghost" style={{ fontSize: '0.85rem' }}>Cancel</button>
                        <button onClick={() => handleAssembleProject(Array.from(selectedChapters))} disabled={submitting || selectedChapters.size === 0} className="btn-primary" style={{ fontSize: '0.85rem' }}>Confirm Assembly</button>
                      </>
                    ) : (
                      <>
                        <button
                          onClick={() => {
                            setSelectedChapters(new Set(chapters.filter(c => c.audio_status === 'done').map(c => c.id)));
                            setIsAssemblyMode(true);
                          }}
                          className="btn-ghost"
                          title={showTooltips ? "Assemble Project" : undefined}
                          aria-label="Assemble Project"
                          style={{ border: '1px solid var(--border)', fontSize: '0.85rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}
                        >
                          <Book size={16} /> <span className="hide-on-mobile">Assemble Project</span>
                        </button>
                        <button
                          onClick={() => handleQueueAllUnprocessed(chapters, jobs, effectiveProjectVoice)}
                          className="btn-ghost"
                          disabled={!anyEnginesEnabled}
                          title={!anyEnginesEnabled ? 'All TTS engines are turned off on the Engines page' : (showTooltips ? 'Queue all unprocessed chapters' : undefined)}
                          aria-label="Queue all unprocessed chapters"
                          style={{ border: '1px solid var(--border)', color: anyEnginesEnabled ? 'var(--action-primary)' : 'var(--text-muted)', fontSize: '0.85rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}
                        >
                          <Zap size={16} /> <span className="hide-on-mobile">Queue Remaining</span>
                        </button>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', background: 'var(--surface-light)', padding: '2px 8px', borderRadius: '8px', border: '1px solid var(--border)' }}>
                            <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>Speaker:</span>
                            <VoiceProfileSelect
                                value={selectedVoice}
                                onChange={handleProjectVoiceChange}
                                options={mergedVoices}
                                defaultLabel={projectDefaultVoiceLabel}
                                style={{ background: 'transparent', border: 'none', padding: '0.25rem 0', maxWidth: '150px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                            />
                        </div>

                        <button
                            onClick={() => handleReorderChapters([...chapters].sort((a,b) => a.title.localeCompare(b.title, undefined, {numeric: true})))}
                            className="btn-ghost"
                            title={showTooltips ? "Sort A-Z" : undefined}
                            aria-label="Sort chapters A-Z"
                            style={{ border: '1px solid var(--border)', fontSize: '0.85rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}
                        >
                            <ArrowUpDown size={16} /> <span className="hide-on-mobile">Sort</span>
                        </button>

                        <button
                            onClick={() => setShowAddModal(true)}
                            className="btn-primary"
                            title={showTooltips ? "Add Chapter" : undefined}
                            aria-label="Add Chapter"
                            style={{ fontSize: '0.85rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}
                        >
                            <Plus size={16} /> <span className="hide-on-mobile">Add Chapter</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>

                <ChapterList
                  chapters={chapters} projectId={effectiveProjectId} jobs={jobs} isAssemblyMode={isAssemblyMode} selectedChapters={selectedChapters}
                  anyEnginesEnabled={anyEnginesEnabled} engines={engines}
                  onSelectChapter={id => setSelectedChapters(prev => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; })}
                  onSelectAll={() => { const allDone = chapters.filter(c => c.audio_status === 'done').map(c => c.id); setSelectedChapters(selectedChapters.size === allDone.length ? new Set() : new Set(allDone)); }}
                  onReorder={(newOrder) => { setChapters(newOrder); handleReorderChapters(newOrder); }}
                  onEditChapter={id => navigate(`/chapter/${id}`)}
                  onRenameChapter={async (id, title) => { await api.updateChapter(id, { title }); await loadData(); }}
                  onQueueChapter={(chap, rebuild) => {
                    if (rebuild) { setConfirmConfig({ title: 'Rebuild Audio', message: 'All audio for this chapter is already complete. Rebuilding will delete the existing render and regenerate from the current segments. Continue?', isDestructive: true, confirmText: 'Yes, Rebuild It', onConfirm: () => handleQueueChapter(chap.id, effectiveProjectVoice, true) }); }
                    else if (chap.char_count > 50000) { setConfirmConfig({ title: 'Large Chapter', message: 'Chapter is long. Queue anyway?', onConfirm: () => handleQueueChapter(chap.id, effectiveProjectVoice) }); }
                    else { handleQueueChapter(chap.id, effectiveProjectVoice); }
                  }}
                  onResetAudio={id => setConfirmConfig({ title: 'Reset Audio', message: 'Delete all audio for this chapter?', isDestructive: true, onConfirm: () => handleResetChapterAudio(id) })}
                  onDeleteChapter={id => setConfirmConfig({ title: 'Delete Chapter', message: 'Permanently delete this chapter?', isDestructive: true, onConfirm: () => handleDeleteChapter(id, chapters.find(c => c.id === id)?.title) })}
                  onExportSample={async chap => { setIsExporting(chap.id); try { const blob = await api.exportChapterVideo(chap.id, { projectId: effectiveProjectId }); downloadBlob(blob, `${chap.title || 'chapter'}-sample.mp4`); } catch (e) { emitToast(e instanceof Error ? e.message : 'Could not create the video.'); } finally { setIsExporting(null); } }}
                  isExporting={isExporting} formatLength={formatLength}
                />
              </div>
            )}
          </>
      </div>

      <AddChapterModal isOpen={showAddModal} onClose={() => setShowAddModal(false)} onSubmit={async (t, tx, f) => { if (await handleCreateChapter(t, tx, f, chapters.length)) setShowAddModal(false); }} submitting={submitting} />
      <EditProjectModal isOpen={showEditProjectModal} onClose={() => setShowEditProjectModal(false)} project={project!} onSubmit={async d => { if (await handleUpdateProject(d)) setShowEditProjectModal(false); }} submitting={submitting} />
      <CoverImageModal isOpen={showCoverModal} onClose={() => setShowCoverModal(false)} imagePath={project?.cover_image_path || ''} />

      <ConfirmModal isOpen={!!confirmConfig} title={confirmConfig?.title || ''} message={confirmConfig?.message || ''} onConfirm={() => { confirmConfig?.onConfirm(); setConfirmConfig(null); }} onCancel={() => setConfirmConfig(null)} isDestructive={confirmConfig?.isDestructive} confirmText={confirmConfig?.confirmText} />
    </div>
  );
};
