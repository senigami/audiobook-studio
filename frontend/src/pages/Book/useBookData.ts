import React from 'react';
import { api } from '@/api';
import type {
  Audiobook,
  Chapter,
  Character,
  Job,
  Project,
  SegmentProgress,
  Settings,
  Speaker,
  SpeakerProfile,
  TtsEngine,
} from '@/types';
import { useProjectActions } from '@/hooks/useProjectActions';
import { deriveChapterLifecycle } from '@/pages/Book/lib/chapterLifecycle';
import { resolveVoiceEngineStatus } from '@/utils/chapterEditorHelpers';
import { buildVoiceOptions, getDefaultVoiceProfileName, getVoiceOptionLabel, resolveBookDefaultVoice } from '@/utils/voiceProfiles';

// Studio may be restarting when a book opens or refreshes.
const RELOAD_RETRY_MS = 2000;

export interface UseBookDataOptions {
  bookId: string;
  jobs?: Record<string, Job>;
  segmentProgress?: Record<string, SegmentProgress>;
  speakerProfiles: SpeakerProfile[];
  speakers: Speaker[];
  settings?: Partial<Settings>;
  engines?: TtsEngine[];
  refreshTrigger?: number;
  segmentUpdate?: { chapterId: string; tick: number };
  chapterUpdate?: { chapterId: string; tick: number };
  navigate?: (path: string) => void;
  onOpenQueue?: () => void;
}

type BookActions = ReturnType<typeof useProjectActions> & {
  handleProjectVoiceChange: (voice: string) => Promise<boolean>;
};

export interface BookDataContextValue {
  bookId: string;
  jobs: Record<string, Job>;
  segmentProgress: Record<string, SegmentProgress>;
  project: Project | null;
  chapters: Chapter[];
  characters: Character[];
  availableAudiobooks: Audiobook[];
  loading: boolean;
  selectedVoice: string;
  /** The app-wide default speaker profile, used when the book has no voice of its own. */
  globalDefaultVoice: string;
  setSelectedVoice: React.Dispatch<React.SetStateAction<string>>;
  speakerProfiles: SpeakerProfile[];
  speakers: Speaker[];
  engines: TtsEngine[];
  mergedVoices: ReturnType<typeof buildVoiceOptions>;
  effectiveProjectVoice: string;
  projectVoiceStatus: ReturnType<typeof resolveVoiceEngineStatus>;
  projectDefaultVoiceLabel: string;
  totalRuntime: number;
  totalPredicted: number | null;
  hasRendered: boolean;
  hasUnrendered: boolean;
  actions: BookActions;
  segmentUpdate?: { chapterId: string; tick: number };
  chapterUpdate?: { chapterId: string; tick: number };
  reload: (isTransition?: boolean) => Promise<void>;
}

export function useBookData({
  bookId,
  jobs = {},
  segmentProgress = {},
  speakerProfiles,
  speakers,
  settings,
  engines = [],
  refreshTrigger = 0,
  segmentUpdate,
  chapterUpdate,
  navigate = () => undefined,
  onOpenQueue,
}: UseBookDataOptions): BookDataContextValue {
  const [project, setProject] = React.useState<Project | null>(null);
  const [allChapters, setChapters] = React.useState<Chapter[]>([]);
  const [characters, setCharacters] = React.useState<Character[]>([]);
  const [availableAudiobooks, setAvailableAudiobooks] = React.useState<Audiobook[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [selectedVoice, setSelectedVoice] = React.useState('');
  const [hasResolvedInitialVoice, setHasResolvedInitialVoice] = React.useState(false);

  // Reloads can overlap and answer out of order. Compare with the last answer
  // shown, not the last one asked for, so a failed newer reload hides nothing.
  const reloadCountRef = React.useRef(0);
  const shownReloadRef = React.useRef(0);
  const currentBookRef = React.useRef(bookId);
  currentBookRef.current = bookId;
  const retryTimerRef = React.useRef<ReturnType<typeof setTimeout>>(undefined);
  const failedReloadRef = React.useRef(0);
  const mountedRef = React.useRef(true);

  const reload = React.useCallback(
    async (isTransition = false) => {
      if (!bookId) return;
      const reloadNumber = ++reloadCountRef.current;
      const isOutdated = () => currentBookRef.current !== bookId || reloadNumber < shownReloadRef.current;
      if (isTransition) setLoading(true);
      try {
        const [projectData, chaptersData, charactersData] = await Promise.all([
          api.fetchProject(bookId),
          api.fetchChapters(bookId),
          api.fetchCharacters(bookId),
        ]);
        if (isOutdated()) return;
        shownReloadRef.current = reloadNumber;
        // An older answer does not make up for a newer reload that failed.
        if (reloadNumber > failedReloadRef.current) clearTimeout(retryTimerRef.current);
        setProject(projectData);
        setChapters(chaptersData);
        setCharacters(charactersData);
        try {
          const audiobooksData = await api.fetchProjectAudiobooks(bookId);
          if (!isOutdated()) setAvailableAudiobooks(audiobooksData || []);
        } catch {
          if (!isOutdated()) setAvailableAudiobooks([]);
        }
      } catch (error) {
        // A failed reload keeps what is on screen; blanking the book here
        // would turn a transient network error into an empty page.
        console.error(error);
        if (!mountedRef.current || isOutdated()) return;
        if ((error as { status?: number } | null)?.status !== 404) {
          failedReloadRef.current = Math.max(failedReloadRef.current, reloadNumber);
          clearTimeout(retryTimerRef.current);
          retryTimerRef.current = setTimeout(() => { void reload(false); }, RELOAD_RETRY_MS);
          return;
        }
      }
      if (currentBookRef.current === bookId) setLoading(false);
    },
    [bookId],
  );

  React.useEffect(() => {
    const isTransition = project?.id !== bookId;
    if (isTransition) {
      setProject(null);
      setChapters([]);
      setCharacters([]);
      setAvailableAudiobooks([]);
      setHasResolvedInitialVoice(false);
    }
    void reload(isTransition);
  }, [bookId, refreshTrigger]);

  // A finished line changes a row's line counts long before its job ends (#770).
  const allChaptersRef = React.useRef(allChapters);
  allChaptersRef.current = allChapters;
  const countRefreshRef = React.useRef({ inFlight: new Set<string>(), askedAgain: new Set<string>() });
  const refreshLineCounts = React.useCallback(async (chapterId: string) => {
    const { inFlight, askedAgain } = countRefreshRef.current;
    // One request at a time per chapter; lines that finish meanwhile share the next one.
    if (inFlight.has(chapterId)) {
      askedAgain.add(chapterId);
      return;
    }
    inFlight.add(chapterId);
    const shownBefore = shownReloadRef.current;
    try {
      const fresh = await api.fetchChapter(chapterId, bookId);
      // A full reload that landed meanwhile is newer than this answer.
      if (mountedRef.current && currentBookRef.current === bookId && shownReloadRef.current === shownBefore) {
        setChapters((current) => current.map((chapter) => (chapter.id === chapterId
          ? { ...chapter, done_segments_count: fresh.done_segments_count, total_segments_count: fresh.total_segments_count }
          : chapter)));
      }
    } catch {
      // The reload at job end brings the counts.
    }
    inFlight.delete(chapterId);
    if (askedAgain.delete(chapterId) && mountedRef.current) void refreshLineCounts(chapterId);
  }, [bookId]);

  const segmentUpdateChapterId = segmentUpdate?.chapterId;
  const segmentUpdateTick = segmentUpdate?.tick;
  React.useEffect(() => {
    if (!segmentUpdateChapterId || !segmentUpdateTick) return;
    if (!allChaptersRef.current.some((chapter) => chapter.id === segmentUpdateChapterId)) return;
    void refreshLineCounts(segmentUpdateChapterId);
  }, [segmentUpdateChapterId, segmentUpdateTick, refreshLineCounts]);

  React.useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearTimeout(retryTimerRef.current);
    };
  }, [bookId]);

  React.useEffect(() => {
    if (!project || speakerProfiles.length === 0) return;

    const projectProfile = project.speaker_profile_name || '';
    if (selectedVoice !== projectProfile || !hasResolvedInitialVoice) {
      setSelectedVoice(projectProfile);
      setHasResolvedInitialVoice(true);
    }
  }, [project, speakerProfiles, selectedVoice, hasResolvedInitialVoice]);

  const mergedVoices = React.useMemo(
    () => buildVoiceOptions(speakerProfiles || [], speakers || [], engines, characters),
    [speakerProfiles, speakers, engines, characters],
  );

  const effectiveProjectVoice = React.useMemo(() => {
    return resolveBookDefaultVoice(
      selectedVoice || project?.speaker_profile_name,
      settings?.default_speaker_profile,
    );
  }, [selectedVoice, project?.speaker_profile_name, settings?.default_speaker_profile]);

  const projectVoiceStatus = React.useMemo(() => {
    return resolveVoiceEngineStatus(effectiveProjectVoice, engines || [], speakerProfiles || []);
  }, [effectiveProjectVoice, engines, speakerProfiles]);

  const projectDefaultVoiceLabel = React.useMemo(() => {
    const fallbackVoiceLabel = getVoiceOptionLabel(effectiveProjectVoice, speakerProfiles, speakers, engines, characters);
    return fallbackVoiceLabel ? `Default Speaker (${fallbackVoiceLabel})` : 'Default Speaker';
  }, [effectiveProjectVoice, speakerProfiles, speakers, engines, characters]);

  const showOrder = (ordered: Chapter[]) => setChapters((current) => {
    const shown = new Set(ordered.map((chapter) => chapter.id));
    return [...ordered, ...current.filter((chapter) => !shown.has(chapter.id))];
  });
  const actions = useProjectActions(bookId, () => reload(false), navigate, onOpenQueue, showOrder);
  // Chapters waiting out their delete-undo window are hidden at once, and
  // every total below (runtime, predicted, rendered flags) leaves them out.
  const chapters = React.useMemo(
    () => allChapters.filter((chapter) => !actions.hiddenChapterIds.has(chapter.id)),
    [allChapters, actions.hiddenChapterIds],
  );

  const chapterLifecycleMap = React.useMemo(
    () => new Map(chapters.map((chapter) => [chapter.id, deriveChapterLifecycle(chapter)] as const)),
    [chapters],
  );

  // A chapter has a real, playable audio asset regardless of whether its
  // lifecycle pill currently reads Rendered, Stale, or Error (a stale/errored
  // chapter can still have a prior render sitting on disk) — totals below key
  // off this rather than a fixed list of lifecycle values so a newly added
  // lifecycle state can't silently fall through and get miscounted.
  const hasRenderedAudioAsset = React.useCallback(
    (chapter: Chapter) => chapter.audio_status === 'done' || !!chapter.has_wav || !!chapter.has_mp3 || !!chapter.has_m4a,
    [],
  );

  const totalRuntime = React.useMemo(
    () => chapters.reduce((acc, chapter) => {
      const lifecycle = chapterLifecycleMap.get(chapter.id);
      if (lifecycle === 'Cast' || hasRenderedAudioAsset(chapter)) {
        return acc + (chapter.audio_length_seconds || 0);
      }
      return acc;
    }, 0),
    [chapterLifecycleMap, chapters, hasRenderedAudioAsset],
  );

  const totalPredicted = React.useMemo(() => {
    const profile = speakerProfiles.find((speakerProfile) => speakerProfile.name === (effectiveProjectVoice || getDefaultVoiceProfileName(speakerProfiles, engines)));
    const engineId = profile?.engine || settings?.default_engine || '';
    const targetEngine = engines.find((engine) => engine.engine_id === engineId);
    const calibratedCps = targetEngine?.calibrated_cps;

    if (!calibratedCps || calibratedCps <= 0) {
      return null;
    }

    return chapters.reduce((acc, chapter) => {
      if (hasRenderedAudioAsset(chapter)) {
        return acc + (chapter.audio_length_seconds || 0);
      }
      // Cast, Ready, Draft — and Stale/Error chapters that never actually
      // produced audio — fall back to the character-count estimate so every
      // chapter contributes something rather than silently dropping out.
      return acc + chapter.char_count / calibratedCps;
    }, 0);
  }, [chapters, effectiveProjectVoice, engines, hasRenderedAudioAsset, settings?.default_engine, speakerProfiles]);

  const hasUnrendered = React.useMemo(
    () => chapters.some((chapter) => chapterLifecycleMap.get(chapter.id) !== 'Rendered'),
    [chapterLifecycleMap, chapters],
  );
  const hasRendered = React.useMemo(
    () => chapters.some((chapter) => chapterLifecycleMap.get(chapter.id) === 'Cast' || hasRenderedAudioAsset(chapter)),
    [chapterLifecycleMap, chapters, hasRenderedAudioAsset],
  );

  const handleProjectVoiceChange = React.useCallback(
    async (voice: string) => {
      const previousVoice = selectedVoice;
      const previousProjectVoice = project?.speaker_profile_name ?? null;
      setSelectedVoice(voice);
      setProject((currentProject) => (
        currentProject ? { ...currentProject, speaker_profile_name: voice || null } : currentProject
      ));
      try {
        await api.updateProject(bookId, { speaker_profile_name: voice || null });
        return true;
      } catch (error) {
        console.error(error);
        setSelectedVoice(previousVoice);
        setProject((currentProject) => (
          currentProject ? { ...currentProject, speaker_profile_name: previousProjectVoice } : currentProject
        ));
        return false;
      }
    },
    [bookId, project?.speaker_profile_name, selectedVoice],
  );

  return {
    bookId,
    globalDefaultVoice: settings?.default_speaker_profile || '',
    jobs,
    segmentProgress,
    project,
    chapters,
    characters,
    availableAudiobooks,
    loading,
    selectedVoice,
    setSelectedVoice,
    speakerProfiles,
    speakers,
    engines,
    mergedVoices,
    effectiveProjectVoice,
    projectVoiceStatus,
    projectDefaultVoiceLabel,
    totalRuntime,
    totalPredicted,
    hasRendered,
    hasUnrendered,
    actions: {
      ...actions,
      handleProjectVoiceChange,
    },
    segmentUpdate,
    chapterUpdate,
    reload,
  };
}
