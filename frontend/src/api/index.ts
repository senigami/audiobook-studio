import type { BookTemplateSummary, InterruptedJob, LocalInsights, OutsideAppRequest, Project, Chapter, ScriptViewResponse, ScriptAssignmentsUpdate } from '@/types';
import type { ChapterLoudness, FinishingSettings, ProjectFinishing } from '@/types/finishing';
import { DEFAULT_VOICE_SENTINEL } from '@/constants/api';
import { ParallelCapRefusedError, readCapRefusal } from '@/api/capRefusal';

export interface SystemHardwareResponse {
  system: string;
  machine: string;
  has_nvidia_gpu: boolean;
  /** Backend-chosen notice code; null when the host needs no message. */
  notice: 'intel_mac' | 'no_gpu' | null;
}

export interface SystemResourcesResponse {
  cpu_pct: number;
  ram_used_gb: number;
  ram_total_gb: number;
  ram_available_gb?: number | null;
  vram_used_gb: number | null;
  vram_total_gb: number | null;
}

export interface EngineConcurrencyEntry {
  engine_id: string;
  engine_class: string;
  manifest_max: number;
  requested_cap: number;
  effective_cap: number;
  /** Why effective_cap is below requested_cap: memory right now, or the engine's own ceiling. */
  limited_by?: 'memory' | 'engine' | null;
  active_count: number;
  safe_max: number;
  hard_max: number;
}

export interface EngineConcurrencyResponse {
  global_cap: number;
  /** What new renders start under right now: the saved cap clamped to the hard limit (#286). */
  global_running_cap?: number;
  global_safe_max: number;
  global_hard_max: number;
  global_cap_is_auto: boolean;
  memory_measurable: boolean;
  engines: EngineConcurrencyEntry[];
}

const parseApiResponse = async (res: Response) => {
  // A proxy or crash page can answer with HTML. Reading it as JSON would
  // surface the parser's own text and drop the HTTP status, so a body that
  // is not JSON reads as "no data" and the status decides.
  let parsed = true;
  let data = null;
  try {
    data = await res.json();
  } catch {
    parsed = false;
  }
  if (res.ok && !parsed) {
    const error = new Error('Unexpected response from the server') as Error & { status?: number };
    error.status = res.status;
    throw error;
  }
  if (!res.ok || data?.status === 'error') {
    const error = new Error(data?.message || data?.detail || 'Request failed') as Error & { status?: number };
    error.status = res.status;
    throw error;
  }
  return data;
};

export interface StaleChapter { id: string; title: string }

/** One installed plugin whose reviewed version is newer than the installed one. */
export interface PluginUpdate {
  engine_id: string;
  name: string;
  installed_version: string;
  available_version: string;
  whats_new: string;
}

/** An engine's account allowance, as validated by the server (answer version 1). */
export interface EngineAccountUsage {
  version: number;
  used: number;
  /** null when the plan has no cap. */
  limit: number | null;
  unit: string;
  /** Unix seconds. */
  resets_at: number | null;
  period_starts_at?: number | null;
  plan: string | null;
  fetched_at: number;
}

export interface PluginUpdateStatus {
  status_version: number;
  updates: PluginUpdate[];
  /** Seconds since the epoch of the last good download, or null when there was none. */
  checked_at: number | null;
  last_check_failed: boolean;
}

export type AssemblyError = Error & { status?: number; staleChapters?: StaleChapter[] };

// The assemble route answers `error` (not `message`), and names the changed
// chapters nobody accepted.
const readAssemblyRefusal = async (res: Response): Promise<AssemblyError> => {
  const data = await res.json().catch(() => null);
  const error = new Error(data?.error || data?.message || 'The server did not say why.') as AssemblyError;
  error.status = res.status;
  if (res.status === 409 && Array.isArray(data?.stale_chapter_ids)) {
    error.staleChapters = data.stale_chapter_ids.map((id: string, index: number) => ({
      id,
      title: data.stale_chapters?.[index] ?? '',
    }));
  }
  return error;
};

// parseApiResponse would turn an object `detail` into "[object Object]", so the
// two cap saves read their own failures.
const failCapSave = async (res: Response): Promise<never> => {
  const data = await res.json().catch(() => null);
  const refusal = readCapRefusal(data);
  if (refusal) throw new ParallelCapRefusedError(refusal);
  const error = new Error(
    typeof data?.detail === 'string' ? data.detail : data?.message || 'Request failed'
  ) as Error & { status?: number };
  error.status = res.status;
  throw error;
};

/** A listening note: what was written about a line, and when in the audio. */
export interface ChapterNote {
  id: string;
  chapter_id: string;
  segment_id: string | null;
  /** Seconds into the chapter audio when the note was started; null when no chapter audio was loaded. */
  position_seconds: number | null;
  text: string;
  created_at: number;
  /** The job that renders the note's line again, once one was asked for. */
  rerender_job_id: string | null;
  rerender_requested_at: number | null;
}

/** A speaker Casting Call offers: a cast member, or a name not in the cast yet. */
export interface CastingSpeaker {
  name: string;
  character_id: string | null;
}

/** What the person picked for a suggestion, as the accept route takes it. */
export type CastingChoice = { character_id: string } | { name: string };

/** Casting Call's read of a chapter: who the dialogue tags say is speaking. Suggestions only. */
export interface CastingSuggestions {
  version: number;
  characters: Array<{ name: string; character_id: string | null; line_count: number; unsure_count: number }>;
  lines: Array<{
    id: string;
    segment_id: string;
    start_offset: number;
    end_offset: number;
    quote: string;
    /** Null when the line is unsettled and no tag names anyone. */
    name: string | null;
    basis: 'you' | 'text' | 'ai' | 'pronoun' | '';
    /** A guess or an unsettled line: never accepted unless a speaker is chosen. */
    needs_review: boolean;
    /** The word the tag used, when it was a pronoun. */
    pronoun: string;
    likely: CastingSpeaker[];
  }>;
}

/** One scratch render started by an audition. */
export interface AuditionResult {
  voice: string;
  job_id: string;
  audio_url: string;
  cloud: boolean;
}

export type AuditionAnswer =
  | { status: 'ok'; results: AuditionResult[] }
  | { status: 'confirm_cloud'; cloud_voices: string[]; message: string };

export const api = {
  fetchHome: async (): Promise<any> => {
    const res = await fetch('/api/home');
    return parseApiResponse(res);
  },
  fetchInsights: async (): Promise<LocalInsights> => {
    const res = await fetch('/api/system/insights');
    return parseApiResponse(res);
  },
  resetRenderStats: async (): Promise<any> => {
    const res = await fetch('/api/system/render-stats/reset', { method: 'POST' });
    return parseApiResponse(res);
  },
  restartTtsServer: async (): Promise<any> => {
    const res = await fetch('/api/system/tts-server/restart', { method: 'POST' });
    return parseApiResponse(res);
  },
  fetchSystemResources: async (): Promise<SystemResourcesResponse> => {
    const res = await fetch('/api/system/resources');
    return parseApiResponse(res);
  },
  fetchSystemHardware: async (): Promise<SystemHardwareResponse> => {
    const res = await fetch('/api/system/hardware');
    return parseApiResponse(res);
  },
  // --- Projects ---
  fetchProjects: async (): Promise<Project[]> => {
    const res = await fetch('/api/projects');
    return parseApiResponse(res);
  },
  fetchProject: async (id: string): Promise<Project> => {
    const res = await fetch(`/api/projects/${id}`);
    return parseApiResponse(res);
  },
  createProject: async (data: { name: string; series?: string; series_position?: number | null; author?: string; speaker_profile_name?: string | null; cover?: File }): Promise<{ status: string; project_id: string }> => {
    const formData = new FormData();
    formData.append('name', data.name);
    if (data.series) formData.append('series', data.series);
    if (data.series_position !== undefined && data.series_position !== null) formData.append('series_position', String(data.series_position));
    if (data.author) formData.append('author', data.author);
    if (data.speaker_profile_name !== undefined) formData.append('speaker_profile_name', data.speaker_profile_name || DEFAULT_VOICE_SENTINEL);
    if (data.cover) formData.append('cover', data.cover);
    const res = await fetch('/api/projects', { method: 'POST', body: formData });
    return parseApiResponse(res);
  },
  /** Render one line in several voices. A cloud voice is only sent once allowCloud is true. */
  fetchChapterNotes: async (chapterId: string): Promise<ChapterNote[]> => {
    const res = await fetch(`/api/chapters/${encodeURIComponent(chapterId)}/notes`, { cache: 'no-store' });
    const data = await parseApiResponse(res);
    return Array.isArray(data?.notes) ? data.notes : [];
  },
  addChapterNote: async (chapterId: string, note: { segment_id: string; text: string; position_seconds: number | null }): Promise<ChapterNote> => {
    const res = await fetch(`/api/chapters/${encodeURIComponent(chapterId)}/notes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(note),
    });
    return (await parseApiResponse(res)).note;
  },
  deleteChapterNote: async (chapterId: string, noteId: string): Promise<void> => {
    const res = await fetch(`/api/chapters/${encodeURIComponent(chapterId)}/notes/${encodeURIComponent(noteId)}`, { method: 'DELETE' });
    await parseApiResponse(res);
  },
  /** Queue the note's line to render again, through the line render route. */
  rerenderChapterNote: async (chapterId: string, noteId: string): Promise<ChapterNote> => {
    const res = await fetch(`/api/chapters/${encodeURIComponent(chapterId)}/notes/${encodeURIComponent(noteId)}/rerender`, { method: 'POST' });
    return (await parseApiResponse(res)).note;
  },
  fetchCastingSuggestions: async (chapterId: string): Promise<CastingSuggestions> => {
    const res = await fetch(`/api/chapters/${encodeURIComponent(chapterId)}/casting-suggestions`, { cache: 'no-store' });
    const data = await parseApiResponse(res);
    return { version: data.version, characters: data.characters ?? [], lines: data.lines ?? [] };
  },
  acceptCastingSuggestions: async (chapterId: string, suggestionIds: string[], choices: Record<string, CastingChoice> = {}): Promise<{ applied: number; skipped: number; created_characters: string[] }> => {
    const res = await fetch(`/api/chapters/${encodeURIComponent(chapterId)}/casting-suggestions/accept`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ suggestion_ids: suggestionIds, choices }),
    });
    const data = await parseApiResponse(res);
    return { applied: data.applied ?? 0, skipped: data.skipped ?? 0, created_characters: data.created_characters ?? [] };
  },
  auditionLine: async (text: string, voices: string[], allowCloud: boolean): Promise<AuditionAnswer> => {
    const res = await fetch('/api/audition', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, voices, allow_cloud: allowCloud }),
    });
    if (res.status === 409) {
      const data = await res.json().catch(() => null);
      if (data?.status === 'confirm_cloud' && Array.isArray(data.cloud_voices)) return data;
      throw new Error(data?.message || 'Request failed');
    }
    return parseApiResponse(res);
  },
  listTemplates: async (): Promise<BookTemplateSummary[]> => {
    const res = await fetch('/api/templates');
    const data = await parseApiResponse(res);
    return Array.isArray(data?.templates) ? data.templates : [];
  },
  saveProjectTemplate: async (projectId: string, name: string): Promise<{ status: string; template: BookTemplateSummary }> => {
    const res = await fetch(`/api/projects/${projectId}/template`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name }),
    });
    return parseApiResponse(res);
  },
  deleteTemplate: async (templateId: string): Promise<{ status: string }> => {
    const res = await fetch(`/api/templates/${templateId}`, { method: 'DELETE' });
    return parseApiResponse(res);
  },
  createProjectFromTemplate: async (
    templateId: string,
    data: { name: string; series?: string; author?: string; series_position?: number | null },
  ): Promise<{ status: string; project_id: string }> => {
    const res = await fetch(`/api/templates/${templateId}/projects`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return parseApiResponse(res);
  },
  updateProject: async (id: string, data: { name?: string; series?: string; series_position?: number | null; author?: string; speaker_profile_name?: string | null; description?: string; cover?: File }): Promise<any> => {
    const formData = new FormData();
    if (data.name) formData.append('name', data.name);
    if (data.series) formData.append('series', data.series);
    if (data.series_position !== undefined) {
      formData.append('series_position', data.series_position === null ? '' : String(data.series_position));
    }
    if (data.author) formData.append('author', data.author);
    if (data.speaker_profile_name !== undefined) formData.append('speaker_profile_name', data.speaker_profile_name || DEFAULT_VOICE_SENTINEL);
    if (data.description !== undefined) formData.append('description', data.description);
    if (data.cover) formData.append('cover', data.cover);
    const res = await fetch(`/api/projects/${id}`, { method: 'PUT', body: formData });
    return parseApiResponse(res);
  },
  deleteProject: async (projectId: string): Promise<any> => {
    const res = await fetch(`/api/projects/${projectId}`, { method: 'DELETE' });
    return parseApiResponse(res);
  },
  // allowStaleIds: changed chapters whose old audio the person accepted. The
  // server refuses any other changed chapter with 409 and names it.
  assembleProject: async (projectId: string, chapterIds?: string[], allowStaleIds: string[] = []): Promise<any> => {
    const formData = new FormData();
    if (chapterIds) {
        formData.append('chapter_ids', JSON.stringify(chapterIds));
    }
    if (allowStaleIds.length > 0) {
        formData.append('allow_stale_ids', JSON.stringify(allowStaleIds));
    }
    const res = await fetch(`/api/projects/${projectId}/assemble`, { method: 'POST', body: formData });
    if (!res.ok) throw await readAssemblyRefusal(res);
    return parseApiResponse(res);
  },
  getInterruptedJobs: async (): Promise<{ jobs: InterruptedJob[]; ready: boolean }> => {
    const res = await fetch('/api/processing_queue/interrupted', { cache: 'no-store' });
    const body = await parseApiResponse(res);
    return { jobs: Array.isArray(body?.jobs) ? body.jobs : [], ready: body?.ready !== false };
  },
  answerInterruptedJobs: async (action: 'resume' | 'discard'): Promise<{ job_ids: string[] }> => {
    const res = await fetch(`/api/processing_queue/interrupted/${action}`, { method: 'POST' });
    return parseApiResponse(res);
  },
  /** Measures the chapter's audio when no fresh measurement is cached. */
  getChapterLoudness: async (projectId: string, chapterId: string, filename?: string | null): Promise<ChapterLoudness> => {
    const query = filename ? `?filename=${encodeURIComponent(filename)}` : '';
    const res = await fetch(`/api/projects/${projectId}/chapters/${chapterId}/assets/loudness${query}`, { cache: 'no-store' });
    return parseApiResponse(res);
  },
  getProjectFinishing: async (projectId: string): Promise<ProjectFinishing> => {
    const res = await fetch(`/api/projects/${projectId}/finishing`, { cache: 'no-store' });
    return parseApiResponse(res);
  },
  updateProjectFinishing: async (projectId: string, patch: Partial<FinishingSettings>): Promise<FinishingSettings> => {
    const res = await fetch(`/api/projects/${projectId}/finishing`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    return (await parseApiResponse(res)).settings;
  },
  // --- Backups ---
  fetchProjectBackups: async (projectId: string): Promise<import('@/types').StoredBackup[]> => {
    const res = await fetch(`/api/projects/${projectId}/backups`);
    return parseApiResponse(res);
  },
  saveProjectBackup: async (projectId: string, comment?: string, includeAudio: boolean = true): Promise<any> => {
    const params = new URLSearchParams();
    if (comment) params.append('comment', comment);
    params.append('include_audio', includeAudio.toString());
    const url = `/api/projects/${projectId}/backup-bundle/save?${params.toString()}`;
    const res = await fetch(url, { method: 'POST' });
    return parseApiResponse(res);
  },
  deleteProjectBackup: async (projectId: string, filename: string): Promise<any> => {
    const res = await fetch(`/api/projects/${projectId}/backups/${encodeURIComponent(filename)}`, { method: 'DELETE' });
    return parseApiResponse(res);
  },
  updateProjectBackupMetadata: async (projectId: string, filename: string, comment: string): Promise<any> => {
    const res = await fetch(`/api/projects/${projectId}/backups/${encodeURIComponent(filename)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ comment })
    });
    return parseApiResponse(res);
  },

  // --- Characters ---
  fetchCharacters: async (projectId: string, chapterId?: string | null): Promise<import('@/types').Character[]> => {
    const params = chapterId ? `?chapter_id=${encodeURIComponent(chapterId)}` : '';
    const res = await fetch(`/api/projects/${projectId}/characters${params}`);
    const data = await parseApiResponse(res);
    return data.characters || [];
  },
  /** Per-book line and word counts for every character, computed by the backend. */
  fetchCharacterRollup: async (projectId: string): Promise<import('@/types').CharacterRollup> => {
    const res = await fetch(`/api/projects/${projectId}/characters/rollup`);
    const data = await parseApiResponse(res);
    return { characters: data.characters || [], narrator: data.narrator };
  },
  createCharacter: async (projectId: string, name: string, speaker_profile_name?: string, default_emotion?: string, color?: string, chapterId?: string | null): Promise<{status: string, character_id: string}> => {
    const formData = new FormData();
    formData.append('name', name);
    if (speaker_profile_name) formData.append('speaker_profile_name', speaker_profile_name);
    if (default_emotion) formData.append('default_emotion', default_emotion);
    if (color) formData.append('color', color);
    if (chapterId) formData.append('chapter_id', chapterId);
    const res = await fetch(`/api/projects/${projectId}/characters`, { method: 'POST', body: formData });
    return parseApiResponse(res);
  },
  promoteCharacter: async (characterId: string): Promise<{status: string}> => {
    const res = await fetch(`/api/characters/${encodeURIComponent(characterId)}/promote`, { method: 'POST' });
    return parseApiResponse(res);
  },
  updateCharacter: async (characterId: string, name?: string, speaker_profile_name?: string, default_emotion?: string, color?: string): Promise<{status: string}> => {
    const formData = new FormData();
    if (name) formData.append('name', name);
    // Allowing empty strings to clear the profile
    if (speaker_profile_name !== undefined) formData.append('speaker_profile_name', speaker_profile_name);
    if (default_emotion !== undefined) formData.append('default_emotion', default_emotion);
    if (color !== undefined) formData.append('color', color);
    const res = await fetch(`/api/characters/${characterId}`, { method: 'PUT', body: formData });
    return parseApiResponse(res);
  },
  deleteCharacter: async (characterId: string): Promise<{status: string}> => {
    const res = await fetch(`/api/characters/${characterId}`, { method: 'DELETE' });
    return parseApiResponse(res);
  },

  // --- Chapters ---
  fetchChapters: async (projectId: string): Promise<Chapter[]> => {
    const res = await fetch(`/api/projects/${projectId}/chapters`);
    return parseApiResponse(res);
  },
  fetchChapter: async (chapterId: string, projectId?: string): Promise<Chapter> => {
    const query = projectId ? `?project_id=${encodeURIComponent(projectId)}` : '';
    // no-store: the editor takes its save base (text_revision) from this read.
    const res = await fetch(`/api/chapters/${chapterId}${query}`, { cache: 'no-store' });
    return parseApiResponse(res);
  },
  createChapter: async (projectId: string, data: { title: string; text_content?: string; sort_order?: number; file?: File }): Promise<{status: string, chapter: Chapter}> => {
    const formData = new FormData();
    formData.append('title', data.title);
    if (data.text_content) formData.append('text_content', data.text_content);
    formData.append('sort_order', (data.sort_order || 0).toString());
    if (data.file) formData.append('file', data.file);
    const res = await fetch(`/api/projects/${projectId}/chapters`, { method: 'POST', body: formData });
    return parseApiResponse(res);
  },
  /** Reads a manuscript file the way chapter import would and returns its word count; stores nothing. */
  previewManuscriptImport: async (file: File): Promise<number> => {
    const formData = new FormData();
    formData.append('file', file);
    const res = await fetch('/api/chapters/import-preview', { method: 'POST', body: formData });
    const body = await parseApiResponse(res);
    return Number(body.word_count) || 0;
  },
  /** Reads an EPUB's own chapter list and the text under each entry. Nothing is stored. */
  previewEpubImport: async (file: File): Promise<{ title: string; chapters: { title: string; text: string; word_count: number }[] }> => {
    // The file is the body itself: the server counts it as it arrives and stops at its limit.
    const res = await fetch('/api/chapters/epub-preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/epub+zip' },
      body: file,
    });
    const body = await parseApiResponse(res);
    return { title: String(body.title ?? ''), chapters: Array.isArray(body.chapters) ? body.chapters : [] };
  },
  // base_revision is the text_revision the edit started from: the server refuses
  // the text write (409) when the stored text has moved on. keepalive lets the
  // request outlive a closing tab.
  updateChapter: async (chapterId: string, data: { title?: string; text_content?: string; speaker_profile_name?: string | null; base_revision?: string }, options?: { keepalive?: boolean }): Promise<{status: string, chapter: Chapter, lost_assignments_count: number}> => {
    const formData = new FormData();
    if (data.title) formData.append('title', data.title);
    if (data.text_content !== undefined) formData.append('text_content', data.text_content ?? '');
    if (data.speaker_profile_name !== undefined) formData.append('speaker_profile_name', data.speaker_profile_name || DEFAULT_VOICE_SENTINEL);
    if (data.base_revision !== undefined) formData.append('base_revision', data.base_revision);
    const res = await fetch(`/api/chapters/${chapterId}`, { method: 'PUT', body: formData, keepalive: options?.keepalive });
    return parseApiResponse(res);
  },
  deleteChapter: async (chapterId: string): Promise<{ status: string }> => {
    const res = await fetch(`/api/chapters/${chapterId}`, { method: 'DELETE' });
    return parseApiResponse(res);
  },
  reorderChapters: async (projectId: string, chapterIds: string[]): Promise<{ status: string }> => {
    const formData = new FormData();
    formData.append('chapter_ids', JSON.stringify(chapterIds));
    const res = await fetch(`/api/projects/${projectId}/reorder_chapters`, { method: 'POST', body: formData });
    return parseApiResponse(res);
  },
  analyzeChapter: async (chapterId: string): Promise<any> => {
    const res = await fetch(`/api/chapters/${chapterId}/analyze`);
    return parseApiResponse(res);
  },
  fetchScriptView: async (chapterId: string): Promise<ScriptViewResponse> => {
    // Live, mutable render state — never serve a stale browser-cached payload
    // (a cached "rendered" payload replays a black prefix on soft nav; see cache: 'no-store').
    const res = await fetch(`/api/chapters/${chapterId}/script-view`, { cache: 'no-store' });
    return parseApiResponse(res);
  },
  fetchChapterRenderGroups: async (projectId: string, chapterId: string): Promise<import('@/api/types').RenderGroupsResponse> => {
    const res = await fetch(`/api/projects/${projectId}/chapters/${chapterId}/render_groups`, { cache: 'no-store' });
    return parseApiResponse(res);
  },
  saveScriptAssignments: async (chapterId: string, payload: ScriptAssignmentsUpdate): Promise<ScriptViewResponse> => {
    const body = JSON.stringify(payload);
    const res = await fetch(`/api/chapters/${chapterId}/script-view/assignments`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body,
      // So a paint on its way survives the page closing. Browsers refuse a
      // keepalive body over about 64 KB.
      keepalive: body.length < 60_000
    });
    if (res.status === 409) {
      const errorData = await res.json();
      const err = new Error(errorData.message || 'Revision mismatch');
      (err as any).status = 409;
      (err as any).expected_base_revision_id = errorData.expected_base_revision_id;
      (err as any).base_revision_id = errorData.base_revision_id;
      throw err;
    }
    return parseApiResponse(res);
  },
  compactScriptView: async (chapterId: string, baseRevisionId?: string): Promise<ScriptViewResponse> => {
    const res = await fetch(`/api/chapters/${chapterId}/script-view/compact`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ base_revision_id: baseRevisionId })
    });
    if (res.status === 409) {
      const errorData = await res.json();
      const err = new Error(errorData.message || 'Revision mismatch');
      (err as any).status = 409;
      (err as any).expected_base_revision_id = errorData.expected_base_revision_id;
      (err as any).base_revision_id = errorData.base_revision_id;
      throw err;
    }
    return parseApiResponse(res);
  },
  previewSourceTextResync: async (chapterId: string, textContent: string): Promise<{
    total_segments_before: number;
    total_segments_after: number;
    preserved_assignments_count: number;
    lost_assignments_count: number;
    affected_character_names: string[];
    is_destructive: boolean;
    lost_assignments?: { segment_id: string; text: string; character_name: string }[];
    changed_lines?: { text: string; kind: 'edited' | 'new' }[];
    changed_lines_count?: number;
    unchanged_lines_count?: number;
  }> => {
    const res = await fetch(`/api/chapters/${chapterId}/source-text/preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text_content: textContent })
    });
    return parseApiResponse(res);
  },
  exportChapterAudio: async (chapterId: string, format: 'wav' | 'mp3'): Promise<Blob> => {
    const res = await fetch(`/api/chapters/${chapterId}/export-audio`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ format }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => null);
      throw new Error(data?.message || 'Audio export failed');
    }
    return res.blob();
  },

  // Renders a short, shareable MP4 (book cover + chapter audio) and returns it
  // as a blob for the caller to download. Local-only: nothing is uploaded.
  exportChapterVideo: async (
    chapterId: string,
    opts?: { projectId?: string; orientation?: 'square' | 'portrait'; duration?: number },
  ): Promise<Blob> => {
    const params = new URLSearchParams();
    if (opts?.projectId) params.set('project_id', opts.projectId);
    if (opts?.orientation) params.set('orientation', opts.orientation);
    if (opts?.duration) params.set('duration', String(opts.duration));
    const qs = params.toString();
    const res = await fetch(`/api/chapters/${chapterId}/export-video${qs ? `?${qs}` : ''}`, {
      method: 'POST',
    });
    if (!res.ok) {
      const data = await res.json().catch(() => null);
      throw new Error(data?.message || 'Video export failed');
    }
    return res.blob();
  },

  // --- Segments ---
  fetchSegments: async (chapterId: string): Promise<import('@/types').ChapterSegment[]> => {
    // Live, mutable segment state — bypass the browser HTTP cache so soft nav re-hydrates fresh.
    const res = await fetch(`/api/chapters/${chapterId}/segments`, { cache: 'no-store' });
    const data = await parseApiResponse(res);
    return data.segments || [];
  },
  updateSegment: async (segmentId: string, data: { character_id?: string | null; speaker_profile_name?: string | null; audio_status?: string; text_content?: string }): Promise<any> => {
    const body: Record<string, string> = {};
    if (data.character_id !== undefined) body.character_id = data.character_id || "";
    if (data.speaker_profile_name !== undefined) body.speaker_profile_name = data.speaker_profile_name || "";
    if (data.audio_status) body.audio_status = data.audio_status;
    if (data.text_content !== undefined) body.text_content = data.text_content;
    const res = await fetch(`/api/segments/${segmentId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return parseApiResponse(res);
  },
  /** Splits one line in two at a character offset; both halves keep its voice. */
  splitSegment: async (segmentId: string, offset: number): Promise<{ segments: import('@/types').ChapterSegment[] }> => {
    const res = await fetch(`/api/segments/${encodeURIComponent(segmentId)}/split`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ offset }),
    });
    return parseApiResponse(res);
  },
  updateSegmentsBulk: async (segmentIds: string[], data: { character_id?: string | null; speaker_profile_name?: string | null; audio_status?: string }): Promise<any> => {
    const res = await fetch('/api/segments/bulk-update', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        segment_ids: segmentIds,
        updates: data,
      }),
    });
    return parseApiResponse(res);
  },
  generateSegments: async (segmentIds: string[], speakerProfile?: string): Promise<any> => {
    const formData = new FormData();
    formData.append('segment_ids', segmentIds.join(','));
    if (speakerProfile) formData.append('speaker_profile', speakerProfile);
    const res = await fetch('/api/segments/generate', { method: 'POST', body: formData });
    return parseApiResponse(res);
  },
  bakeChapter: async (chapterId: string): Promise<any> => {
    const res = await fetch(`/api/chapters/${chapterId}/bake`, { method: 'POST' });
    return parseApiResponse(res);
  },
  cancelChapterGeneration: async (chapterId: string): Promise<any> => {
    const res = await fetch(`/api/chapters/${chapterId}/cancel`, { method: 'POST' });
    return parseApiResponse(res);
  },

  deleteAudiobook: async (filename: string, projectId?: string): Promise<any> => {
    const res = await fetch(`/api/audiobook/${encodeURIComponent(filename)}${projectId ? `?project_id=${projectId}` : ''}`, { method: 'DELETE' });
    return parseApiResponse(res);
  },
  resetChapter: async (chapterId: string): Promise<any> => {
    const res = await fetch(`/api/chapters/${chapterId}/reset`, { method: 'POST' });
    return parseApiResponse(res);
  },
  exportSample: async (chapterId: string, projectId?: string): Promise<{ url: string; status?: string; message?: string }> => {
    const url = `/api/chapters/${chapterId}/export-sample${projectId ? `?project_id=${projectId}` : ''}`;
    const res = await fetch(url, { method: 'POST' });
    return parseApiResponse(res);
  },

  // --- Processing Queue ---
  getProcessingQueue: async (): Promise<any[]> => {
    const res = await fetch('/api/processing_queue');
    return parseApiResponse(res);
  },
  addProcessingQueue: async (projectId: string, chapterId: string, splitPart: number = 0, speakerProfile?: string, forceRerender: boolean = false): Promise<any> => {
    const formData = new FormData();
    formData.append('project_id', projectId);
    formData.append('chapter_id', chapterId);
    formData.append('split_part', splitPart.toString());
    if (speakerProfile) formData.append('speaker_profile', speakerProfile);
    if (forceRerender) formData.append('force_rerender', 'true');
    const res = await fetch('/api/processing_queue', { method: 'POST', body: formData });
    return parseApiResponse(res);
  },
  fetchAudiobooks: async (): Promise<any> => {
    const res = await fetch('/api/audiobooks');
    return parseApiResponse(res);
  },
  fetchProjectAudiobooks: async (projectId: string): Promise<any> => {
    const res = await fetch(`/api/projects/${projectId}/audiobooks`);
    return parseApiResponse(res);
  },
  reorderProcessingQueue: async (queueIds: string[]): Promise<any> => {
    const res = await fetch('/api/processing_queue/reorder', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ queue_ids: queueIds })
    });
    return parseApiResponse(res);
  },
  removeProcessingQueue: async (queueId: string): Promise<any> => {
    const res = await fetch(`/api/processing_queue/${encodeURIComponent(queueId)}`, { method: 'DELETE' });
    return parseApiResponse(res);
  },
  clearProcessingQueue: async (): Promise<any> => {
    const res = await fetch('/api/processing_queue', { method: 'DELETE' });
    return parseApiResponse(res);
  },
  clearCompletedJobs: async (): Promise<any> => {
    const res = await fetch('/api/processing_queue/clear_completed', { method: 'POST' });
    return parseApiResponse(res);
  },
  toggleQueuePause: async (paused: boolean): Promise<any> => {
    const endpoint = paused ? '/api/generation/pause' : '/api/generation/resume';
    const res = await fetch(endpoint, { method: 'POST' });
    return parseApiResponse(res);
  },

  updateAudiobookMetadata: async (projectId: string, filename: string, description: string): Promise<any> => {
    const res = await fetch(`/api/projects/${projectId}/audiobooks/${encodeURIComponent(filename)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ description })
    });
    return parseApiResponse(res);
  },

  // --- Engines ---
  fetchEngines: async (): Promise<any[]> => {
    const res = await fetch('/api/engines');
    return parseApiResponse(res);
  },
  fetchEngineVoices: async (engineId: string): Promise<{ engine_id: string; voices: any[] }> => {
    const res = await fetch(`/api/engines/${encodeURIComponent(engineId)}/voices`);
    return parseApiResponse(res);
  },
  fetchEngineUsage: async (engineId: string, refresh = false): Promise<{ engine_id: string; usage: EngineAccountUsage | null }> => {
    const res = await fetch(`/api/engines/${encodeURIComponent(engineId)}/usage${refresh ? '?refresh=true' : ''}`);
    return parseApiResponse(res);
  },
  updateEngineSettings: async (engineId: string, settings: Record<string, any>): Promise<any> => {
    const res = await fetch(`/api/engines/${encodeURIComponent(engineId)}/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(settings),
    });
    return parseApiResponse(res);
  },
  clearEngineSetting: async (engineId: string, settingKey: string): Promise<any> => {
    const res = await fetch(`/api/engines/${encodeURIComponent(engineId)}/settings/${encodeURIComponent(settingKey)}`, {
      method: 'DELETE',
    });
    return parseApiResponse(res);
  },
  refreshPlugins: async (): Promise<any> => {
    const res = await fetch('/api/engines/refresh', { method: 'POST' });
    return parseApiResponse(res);
  },
  fetchEngineBusy: async (engineId: string): Promise<boolean> => {
    const res = await fetch(`/api/engines/${encodeURIComponent(engineId)}/busy`);
    return Boolean((await parseApiResponse(res)).busy);
  },
  updateVoiceSettings: async (voiceName: string, settings: Record<string, any>): Promise<any> => {
    const res = await fetch(`/api/speaker-profiles/${encodeURIComponent(voiceName)}/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(settings),
    });
    return parseApiResponse(res);
  },
  verifyEngine: async (engineId: string): Promise<any> => {
    const res = await fetch(`/api/engines/${encodeURIComponent(engineId)}/verify`, { method: 'POST' });
    return parseApiResponse(res);
  },
  /** Runs the engine's first-start check again; answers before it finishes. */
  retryFirstStart: async (engineId: string): Promise<any> => {
    const res = await fetch(`/api/engines/${encodeURIComponent(engineId)}/first-start/retry`, { method: 'POST' });
    return parseApiResponse(res);
  },
  installEngineDependencies: async (engineId: string): Promise<any> => {
    const res = await fetch(`/api/engines/${encodeURIComponent(engineId)}/install`, { method: 'POST' });
    return parseApiResponse(res);
  },
  removeEnginePlugin: async (
    engineId: string,
    options?: { deleteData?: boolean },
  ): Promise<any> => {
    const deleteData = options?.deleteData ?? false;
    const res = await fetch(
      `/api/engines/${encodeURIComponent(engineId)}?delete_data=${deleteData ? 'true' : 'false'}`,
      { method: 'DELETE' },
    );
    return parseApiResponse(res);
  },
  fetchEngineDataSize: async (engineId: string): Promise<{ bytes: number }> => {
    const res = await fetch(`/api/engines/${encodeURIComponent(engineId)}/data-size`);
    return parseApiResponse(res);
  },
  fetchEngineLogs: async (engineId: string): Promise<any> => {
    const res = await fetch(`/api/engines/${encodeURIComponent(engineId)}/logs`);
    return parseApiResponse(res);
  },
  fetchEngineScenarios: async (engineId: string): Promise<any> => {
    const res = await fetch(`/api/engines/${encodeURIComponent(engineId)}/dev/scenarios`);
    return parseApiResponse(res);
  },
  testEngine: async (engineId: string): Promise<any> => {
    const res = await fetch(`/api/engines/${encodeURIComponent(engineId)}/test`, { method: 'POST' });
    return parseApiResponse(res);
  },
  resetEngineCalibration: async (engineId: string, model?: string): Promise<any> => {
    const params = new URLSearchParams();
    if (model) params.append('model', model);
    const url = `/api/engines/${encodeURIComponent(engineId)}/calibrate/reset?${params.toString()}`;
    const res = await fetch(url, { method: 'POST' });
    return parseApiResponse(res);
  },

  importEnginePlugin: async (file: File): Promise<any> => {
    const formData = new FormData();
    formData.append('file', file);
    const res = await fetch('/api/engines/import', {
      method: 'POST',
      body: formData,
    });
    return parseApiResponse(res);
  },

  previewEnginePlugin: async (file: File): Promise<any> => {
    const formData = new FormData();
    formData.append('file', file);
    const res = await fetch('/api/engines/preview', {
      method: 'POST',
      body: formData,
    });
    return parseApiResponse(res);
  },

  previewGithubEnginePlugin: async (gitUrl: string): Promise<any> => {
    const res = await fetch('/api/engines/preview_github', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ git_url: gitUrl }),
    });
    return parseApiResponse(res);
  },

  confirmEnginePlugin: async (token: string): Promise<any> => {
    const res = await fetch(`/api/engines/confirm/${encodeURIComponent(token)}`, { method: 'POST' });
    return parseApiResponse(res);
  },

  cancelEnginePluginStaging: async (token: string): Promise<any> => {
    const res = await fetch(`/api/engines/staging/${encodeURIComponent(token)}`, { method: 'DELETE' });
    return parseApiResponse(res);
  },

  fetchEngineRequirements: async (engineId: string): Promise<any> => {
    const res = await fetch(`/api/engines/${encodeURIComponent(engineId)}/requirements`);
    return parseApiResponse(res);
  },
  installPlugin: async (): Promise<any> => {
    const res = await fetch('/api/engines/install', { method: 'POST' });
    return parseApiResponse(res);
  },

  /** Installed plugins with a newer reviewed version. Never downloads the list. */
  fetchPluginUpdates: async (): Promise<PluginUpdateStatus> => {
    const res = await fetch('/api/engines/updates');
    return parseApiResponse(res);
  },
  /** Asks the server to download the reviewed list if a day has passed, or now when `force`. */
  checkPluginUpdates: async (force: boolean): Promise<PluginUpdateStatus & { downloaded?: boolean }> => {
    const res = await fetch('/api/engines/updates/check', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ force }),
    });
    return parseApiResponse(res);
  },
  updateEnginePlugin: async (engineId: string): Promise<{ ok: boolean; engine_id: string; version: string; previous_version: string }> => {
    const res = await fetch(`/api/engines/${encodeURIComponent(engineId)}/update`, { method: 'POST' });
    return parseApiResponse(res);
  },
  fetchOfficialPluginRegistry: async (): Promise<any> => {
    const res = await fetch('/api/engines/registry');
    return parseApiResponse(res);
  },
  fetchEngineConcurrency: async (): Promise<EngineConcurrencyResponse> => {
    const res = await fetch('/api/engines/concurrency');
    return parseApiResponse(res);
  },
  fetchTtsApiStatus: async (): Promise<{ enabled: boolean; has_key: boolean }> => {
    const res = await fetch('/api/settings/tts-api');
    return parseApiResponse(res);
  },
  fetchTtsApiRecentRequests: async (): Promise<OutsideAppRequest[]> => {
    const res = await fetch('/api/settings/tts-api/requests', { cache: 'no-store' });
    const data = await parseApiResponse(res);
    return Array.isArray(data?.requests) ? data.requests : [];
  },
  setTtsApiEnabled: async (enabled: boolean): Promise<void> => {
    const res = await fetch('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tts_api_enabled: enabled }),
    });
    if (!res.ok) throw new Error(`Saving the external API setting failed (${res.status})`);
  },
  fetchTtsApiKey: async (): Promise<string> => {
    const res = await fetch('/api/settings/tts-api-key', { cache: 'no-store' });
    const body = await parseApiResponse(res);
    return String(body.key || '');
  },
  /**
   * Asks the external API what it answers right now, the way an outside app would
   * but with no key: 403 means off, 401 means on (a key is needed). Never sends
   * the key or any cookie. Resolves to the HTTP status.
   */
  probeTtsApi: async (): Promise<number> => {
    // The header names this check in the recent requests list.
    const res = await fetch('/api/v1/tts/engines', {
      cache: 'no-store', credentials: 'omit', headers: { 'X-Studio-Status-Check': '1' },
    });
    return res.status;
  },
  regenerateTtsApiKey: async (): Promise<string> => {
    const res = await fetch('/api/settings/tts-api-key/regenerate', { method: 'POST' });
    const body = await parseApiResponse(res);
    return String(body.key || '');
  },
  saveParallelCap: async (cap: number | null): Promise<any> => {
    const res = await fetch('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tts_parallel_cap: cap }),
    });
    if (!res.ok) return failCapSave(res);
    return parseApiResponse(res);
  },
  saveEngineCap: async (engineId: string, cap: number | null): Promise<any> => {
    const res = await fetch(`/api/engines/${encodeURIComponent(engineId)}/concurrency`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cap }),
    });
    if (!res.ok) return failCapSave(res);
    return parseApiResponse(res);
  },

  // --- Pronunciation Lexicon ---
  fetchLexicon: async (projectId: string): Promise<import('@/types').LexiconEntry[]> => {
    const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/lexicon`);
    const data = await parseApiResponse(res);
    return Array.isArray(data?.entries) ? data.entries : [];
  },
  addLexiconEntry: async (
    projectId: string, word: string, replacement: string, scope: import('@/types').LexiconScope = 'book',
  ): Promise<import('@/types').LexiconEntry> => {
    const formData = new FormData();
    formData.append('word', word);
    formData.append('replacement', replacement);
    if (scope !== 'book') formData.append('scope', scope);
    const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/lexicon`, {
      method: 'POST',
      body: formData,
    });
    const data = await parseApiResponse(res);
    return { id: String(data.id), project_id: projectId, word, replacement, scope, active: true };
  },
  /** Render a respelling in the book's voice. A cloud voice is only sent once allowCloud is true. */
  previewLexiconEntry: async (projectId: string, text: string, allowCloud: boolean): Promise<AuditionAnswer> => {
    const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/lexicon/preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, allow_cloud: allowCloud }),
    });
    if (res.status === 409) {
      const data = await res.json().catch(() => null);
      if (data?.status === 'confirm_cloud' && Array.isArray(data.cloud_voices)) return data;
      throw new Error(data?.message || 'Request failed');
    }
    return parseApiResponse(res);
  },
  updateLexiconEntry: async (projectId: string, entryId: string, word: string, replacement: string): Promise<import('@/types').LexiconEntry> => {
    const formData = new FormData();
    formData.append('word', word);
    formData.append('replacement', replacement);
    const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/lexicon/${encodeURIComponent(entryId)}`, {
      method: 'PUT',
      body: formData,
    });
    await parseApiResponse(res);
    return { id: entryId, project_id: projectId, word, replacement };
  },
  deleteLexiconEntry: async (projectId: string, entryId: string): Promise<{ status: string }> => {
    const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/lexicon/${encodeURIComponent(entryId)}`, {
      method: 'DELETE',
    });
    return parseApiResponse(res);
  },

  exportVoiceBundleUrl: (voiceName: string, includeSourceWavs: boolean = false): string => {
    const params = new URLSearchParams({ include_source_wavs: String(includeSourceWavs) });
    return `/api/voices/${encodeURIComponent(voiceName)}/bundle/download?${params.toString()}`;
  },

  /** The voice as a zip. Throws with the server's reason when it can't be exported yet. */
  exportVoiceBundle: async (voiceName: string, includeSourceWavs: boolean = false): Promise<Blob> => {
    const res = await fetch(api.exportVoiceBundleUrl(voiceName, includeSourceWavs));
    if (!res.ok) await parseApiResponse(res);
    return res.blob();
  },

  importVoiceBundle: async (file: File): Promise<{ status: string; voice_name: string; original_voice_name: string; was_renamed: boolean; variants: string[] }> => {
    const formData = new FormData();
    formData.append('file', file);
    const res = await fetch('/api/voices/bundle/import', { method: 'POST', body: formData });
    return parseApiResponse(res);
  },

  // --- Voice Metadata (Phase C endpoints) ---
  listVoicesWithMetadata: async (): Promise<import('@/types').VoiceMetadata[]> => {
    const res = await fetch('/api/voices/');
    return parseApiResponse(res);
  },
  /** Books that name each voice profile: `{ version: 1, profiles: { [profileName]: projectIds[] } }`. */
  getVoiceUsage: async (): Promise<{ version: number; profiles: Record<string, string[]> }> => {
    const res = await fetch('/api/voices/usage');
    return parseApiResponse(res);
  },

  // --- Voice variant version history ---
  listVoiceVersions: async (
    voiceName: string
  ): Promise<{
    versions: Array<{
      id: string;
      created_at: number;
      backfilled: boolean;
      engine_id: string;
      model: string | null;
      test_text: string;
      sample_count: number;
      has_artifact: boolean;
      is_active: boolean;
      artifact_url: string | null;
    }>;
    active_version_id: string | null;
  }> => {
    const res = await fetch(`/api/speaker-profiles/${encodeURIComponent(voiceName)}/versions`);
    return parseApiResponse(res);
  },

  promoteVoiceVersion: async (
    voiceName: string,
    versionId: string
  ): Promise<{ status: string; active_version_id?: string; message?: string }> => {
    const res = await fetch(
      `/api/speaker-profiles/${encodeURIComponent(voiceName)}/versions/${encodeURIComponent(versionId)}/promote`,
      { method: 'POST' }
    );
    return parseApiResponse(res);
  },

  runVersionAbTest: async (
    voiceName: string,
    versionAId: string,
    versionBId: string,
    testText: string
  ): Promise<{
    status: string;
    results?: Record<'a' | 'b', { mode: 'cached' | 'job'; audio_url?: string; job_id?: string }>;
    message?: string;
  }> => {
    const res = await fetch(
      `/api/speaker-profiles/${encodeURIComponent(voiceName)}/versions/ab-test`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ version_a_id: versionAId, version_b_id: versionBId, test_text: testText }),
      }
    );
    return parseApiResponse(res);
  },

  patchVoiceMetadata: async (
    voiceId: string,
    patch: {
      description?: string;
      attributes?: import('@/types').VoiceAttributes;
      tags?: string[];
      languages?: string[];
    }
  ): Promise<import('@/types').VoiceMetadata> => {
    const res = await fetch(`/api/voices/${encodeURIComponent(voiceId)}/metadata`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    // Surface 422 verbatim — caller catches the thrown Error.message
    return parseApiResponse(res);
  },
  uploadVoiceIcon: async (voiceId: string, file: File): Promise<{ status: string; image: string }> => {
    const formData = new FormData();
    formData.append('file', file);
    const res = await fetch(`/api/voices/${encodeURIComponent(voiceId)}/icon`, {
      method: 'POST',
      body: formData,
    });
    return parseApiResponse(res);
  },
  castVoices: async (params: {
    character: { name: string; description?: string; notes?: string; inferred_gender?: string; inferred_age?: string; inferred_class?: string };
    catalog: Array<Record<string, unknown>>;
    projectLanguage?: string;
    limit?: number;
  }): Promise<import('@/types').CastingResponse> => {
    const res = await fetch('/api/voices/cast', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contract_version: '1.0',
        character: params.character,
        project_language: params.projectLanguage || '',
        catalog: params.catalog,
        limit: params.limit ?? 5,
      }),
    });
    // Surface 422 (unknown contract_version/card_version major) verbatim — caller catches the thrown Error.message
    return parseApiResponse(res);
  },

  // --- Hugging Face voice browse/import/export ---
  searchHfVoices: async (query?: string): Promise<import('@/types').HfSearchResponse> => {
    const params = new URLSearchParams();
    if (query) params.append('q', query);
    const qs = params.toString();
    const res = await fetch(`/api/voices/huggingface/search${qs ? `?${qs}` : ''}`);
    return parseApiResponse(res);
  },
  inspectHfVoice: async (hubId: string, revision?: string): Promise<import('@/types').HfVoiceCard> => {
    const params = new URLSearchParams({ hub_id: hubId });
    if (revision) params.append('revision', revision);
    const res = await fetch(`/api/voices/huggingface/inspect?${params.toString()}`);
    return parseApiResponse(res);
  },
  importHfVoice: async (params: {
    hubId: string;
    revision?: string;
    consent: boolean;
    voiceName?: string;
  }): Promise<import('@/types').HfImportResult> => {
    const res = await fetch('/api/voices/huggingface/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        hub_id: params.hubId,
        revision: params.revision,
        consent: params.consent,
        voice_name: params.voiceName,
      }),
    });
    // Surface 422 (consent not granted, no usable audio, invalid hub_id) verbatim.
    return parseApiResponse(res);
  },
  exportHfVoice: async (voiceId: string): Promise<{ status: string; bundle_path: string; bundle_name: string }> => {
    const res = await fetch('/api/voices/huggingface/export', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ voice_id: voiceId }),
    });
    return parseApiResponse(res);
  },
  previewHfUpload: async (params: {
    voiceId: string;
    hubId: string;
  }): Promise<import('@/types').HfPublishPreview | { status: 'generating'; job_id: string; message: string }> => {
    const res = await fetch('/api/voices/huggingface/upload/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ voice_id: params.voiceId, hub_id: params.hubId }),
    });
    return parseApiResponse(res);
  },
  uploadHfVoice: async (params: {
    voiceId: string;
    hubId: string;
    consent: boolean;
    previewId: string;
    isPrivate: boolean;
    extraTags?: string[];
  }): Promise<
    | { status: 'ok'; hub_id: string; commit_id: string; provenance_saved: boolean; metadata: import('@/types').VoiceMetadata | null }
    | { status: 'generating'; job_id: string; message: string }
  > => {
    const res = await fetch('/api/voices/huggingface/upload', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ voice_id: params.voiceId, hub_id: params.hubId, consent: params.consent,
        preview_id: params.previewId,
        private: params.isPrivate, extra_tags: params.extraTags || [] }),
    });
    // Surface 422 (no token configured, invalid hub_id) verbatim.
    return parseApiResponse(res);
  },
};
