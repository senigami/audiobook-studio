import { useState, useRef } from 'react';
import { clearLastChapterTab } from '@/pages/Book/lib/chapterTab';
import { clearLastChapter } from '@/pages/Book/lib/stages';
import { usePendingDeletes } from '@/hooks/usePendingDeletes';
import { api, type AssemblyError, type StaleChapter } from '@/api';
import { emitToast } from '@/utils/toast';
import { sendPendingQueueRemovals } from '@/store/queueRemovals';
import type { Chapter } from '@/types';

export interface AssemblyStart {
  ok: boolean;
  /** Changed chapters the server refused because nobody accepted their old audio. */
  staleChapters?: StaleChapter[];
}

export function useProjectActions(
  projectId: string,
  onDataRefresh: () => Promise<void>,
  navigate: (path: string) => void,
  onOpenQueue?: () => void,
  /** Shows a new chapter order at once, before it is saved. */
  onReorder?: (chapters: Chapter[]) => void,
) {
  const [submitting, setSubmitting] = useState(false);
  const reorderTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Chapters waiting out their undo window; callers hide them from lists.
  const { hiddenIds: hiddenChapterIds, schedule: scheduleDelete } = usePendingDeletes();

  const handleCreateChapter = async (title: string, text: string, file: File | null, sortOrder: number, onCreated?: (chapter: Chapter) => void) => {
    setSubmitting(true);
    try {
      const created = await api.createChapter(projectId, {
        title,
        text_content: text,
        sort_order: sortOrder,
        file: file || undefined
      });
      await onDataRefresh();
      if (created?.chapter) onCreated?.(created.chapter);
      return true;
    } catch (e) {
      console.error("Failed to create chapter", e);
      emitToast("Couldn't create chapter. Please try again.");
      return false;
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdateProject = async (data: { name: string; series: string; series_position?: number | null; author: string; description?: string; cover?: File | null }) => {
    setSubmitting(true);
    try {
      await api.updateProject(projectId, {
        name: data.name,
        series: data.series,
        series_position: data.series_position ?? null,
        author: data.author,
        description: data.description,
        cover: data.cover || undefined
      });
      await onDataRefresh();
      return true;
    } catch (e) {
      console.error("Failed to update project", e);
      return false;
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteChapter = async (chapterId: string, title?: string) => {
    // Deleting a chapter is a real, unrecoverable backend delete. The row hides
    // now; the request waits for the undo window (usePendingDeletes).
    const label = title || 'chapter';
    scheduleDelete(chapterId, {
      message: `Deleted ${label}`,
      failureMessage: `Couldn't delete ${label}`,
      run: async () => {
        await api.deleteChapter(chapterId);
        clearLastChapterTab(chapterId);
        clearLastChapter(projectId, chapterId);
        await onDataRefresh();
      },
    });
    return true;
  };

  const handleReorderChapters = async (reorderedChapters: Chapter[]) => {
    onReorder?.(reorderedChapters);
    if (reorderTimeoutRef.current) {
        clearTimeout(reorderTimeoutRef.current);
    }
    
    reorderTimeoutRef.current = setTimeout(async () => {
        try {
            await api.reorderChapters(projectId, reorderedChapters.map(c => c.id));
        } catch (e) {
            console.error("Failed to save chapter order", e);
            emitToast("Couldn't save the new chapter order.");
        }
        // A reload during the wait may have put the old order back.
        await onDataRefresh();
    }, 500);
  };

  const handleQueueChapter = async (chapterId: string, selectedVoice?: string, rebuild: boolean = false) => {
    try {
        // A rebuild (force) is one request: the server checks it can render before
        // it clears any audio. A plain queue keeps audio and only renders gaps.
        await api.addProcessingQueue(projectId, chapterId, 0, selectedVoice || undefined, rebuild);
        await onDataRefresh();
        return true;
    } catch (e) {
        console.error("Failed to enqueue", e);
        // Show the server's refusal, as the chapter page does (#510).
        emitToast(e instanceof Error ? e.message : 'Failed to queue chapter.', undefined, { tone: 'error' });
        return false;
    }
  };

  const handleResetChapterAudio = async (chapterId: string) => {
    try {
      await api.resetChapter(chapterId);
      await onDataRefresh();
      return true;
    } catch (e) {
      console.error("Reset failed", e);
      return false;
    }
  };

  const handleQueueAllUnprocessed = async (chapters: Chapter[], jobs: any, selectedVoice?: string) => {
    setSubmitting(true);
    try {
        // A chapter just removed from the queue is still queued on the server
        // until its undo window ends. Queueing the rest settles that first.
        const removed = await sendPendingQueueRemovals();
        if (removed.size) {
            chapters = await api.fetchChapters(projectId);
            jobs = Object.fromEntries(Object.entries(jobs ?? {}).filter(([id]) => !removed.has(id)));
        }
        return await queueUnprocessed(chapters, jobs, selectedVoice);
    } catch (e) {
        console.error("Failed to enqueue all", e);
        const message = e instanceof Error ? e.message : "Some chapters failed to queue.";
        emitToast(message, undefined, { tone: 'error' });
        return { success: false, message };
    } finally {
        setSubmitting(false);
    }
  };

  const queueUnprocessed = async (chapters: Chapter[], jobs: any, selectedVoice?: string) => {
    const liveQueuedChapterIds = new Set(
        Object.values(jobs)
            // #337: the book assembly is skipped by kind; engine names the engine only.
            .filter((j: any) => j.kind !== 'assembly' && (j.status === 'queued' || j.status === 'waiting_for_resources' || j.status === 'running'))
            .map((j: any) => {
                // A job from a live update can arrive without chapter_file:
                // match it by chapter_id, or skip it, never throw (#626).
                if (typeof j.chapter_file !== 'string') return j.chapter_id ?? null;
                const stem = j.chapter_file.replace('.txt', '');
                const parts = stem.split('_'); 
                if (parts.length > 1 && !isNaN(Number(parts[parts.length - 1]))) {
                    parts.pop(); 
                }
                return parts.join('_');
            })
            .filter((id: string | null): id is string => Boolean(id))
    );

    const unprocessed = chapters.filter(c => 
        (c.audio_status === 'unprocessed' || c.audio_status === 'error') && 
        !liveQueuedChapterIds.has(c.id)
    );

    if (unprocessed.length === 0) {
        const message = "Every chapter is already rendered or in the queue.";
        emitToast(message);
        return { success: false, message };
    }

    for (const chap of unprocessed) {
        // A chapter's own voice wins over the book voice, as on the chapter page (#510).
        await api.addProcessingQueue(projectId, chap.id, 0, chap.speaker_profile_name || selectedVoice || undefined);
    }
    await onDataRefresh();
    if (onOpenQueue) {
        onOpenQueue();
    } else {
        navigate('/queue');
    }
    return { success: true };
  };

  const handleAssembleProject = async (chapterIds: string[], allowStaleIds: string[] = []): Promise<AssemblyStart> => {
    setSubmitting(true);
    try {
        await api.assembleProject(projectId, chapterIds, allowStaleIds);
    } catch (e) {
        setSubmitting(false);
        const { staleChapters, message } = e as AssemblyError;
        // The list on screen may predate the refusal, so bring it up to date.
        void onDataRefresh().catch((err) => console.error("Refresh after a refused assembly failed", err));
        if (staleChapters?.length) return { ok: false, staleChapters };
        console.error("Assembly failed", e);
        emitToast(`Couldn’t assemble the book. ${message}`, undefined, { tone: 'error' });
        return { ok: false };
    }
    try {
        await onDataRefresh();
    } catch (e) {
        // The assembly is running; a failed refresh must not read as a refusal.
        console.error("Refresh after starting the assembly failed", e);
    } finally {
      setSubmitting(false);
    }
    return { ok: true };
  };

  const handleDeleteAudiobook = async (filename: string) => {
    try {
      await api.deleteAudiobook(filename, projectId);
      await onDataRefresh();
      return true;
    } catch (e) {
      console.error("Delete failed", e);
      return false;
    }
  };

  const handleSaveBackup = async (comment?: string, includeAudio: boolean = true) => {
    setSubmitting(true);
    try {
      await api.saveProjectBackup(projectId, comment, includeAudio);
      await onDataRefresh();
      return true;
    } catch (e) {
      console.error("Backup failed", e);
      return false;
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteBackup = async (filename: string) => {
    try {
      await api.deleteProjectBackup(projectId, filename);
      await onDataRefresh();
      return true;
    } catch (e) {
      console.error("Backup delete failed", e);
      return false;
    }
  };

  const handleUpdateBackupMetadata = async (filename: string, comment: string) => {
    try {
      await api.updateProjectBackupMetadata(projectId, filename, comment);
      return true;
    } catch (e) {
      console.error("Failed to update backup comment", e);
      return false;
    }
  };

  const handleUpdateAudiobookMetadata = async (filename: string, description: string) => {
    try {
      await api.updateAudiobookMetadata(projectId, filename, description);
      return true;
    } catch (e) {
      console.error("Failed to update audiobook description", e);
      return false;
    }
  };

  return {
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
  };
}
