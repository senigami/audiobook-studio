import { useState, useRef } from 'react';
import { api } from '@/api';
import { emitToast, TOAST_VISIBLE_MS } from '@/utils/toast';
import type { Chapter } from '@/types';

export function useProjectActions(
  projectId: string,
  onDataRefresh: () => Promise<void>,
  navigate: (path: string) => void,
  onOpenQueue?: () => void
) {
  const [submitting, setSubmitting] = useState(false);
  const reorderTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Pending, undoable chapter deletes keyed by chapter id — the actual delete
  // request is deferred until the toast's undo window elapses.
  const pendingChapterDeletesRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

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

  const handleDeleteChapter = async (chapterId: string) => {
    // Deleting a chapter is a real, unrecoverable backend delete — defer the
    // actual request until the toast's undo window elapses so "Undo" can
    // cancel it before it ever happens.
    const existingPending = pendingChapterDeletesRef.current[chapterId];
    if (existingPending) clearTimeout(existingPending);

    pendingChapterDeletesRef.current[chapterId] = setTimeout(async () => {
      delete pendingChapterDeletesRef.current[chapterId];
      try {
        await api.deleteChapter(chapterId);
        await onDataRefresh();
      } catch (e) {
        console.error("Delete failed", e);
      }
    }, TOAST_VISIBLE_MS);

    emitToast('Chapter deleted.', {
      label: 'Undo',
      onClick: () => {
        const pending = pendingChapterDeletesRef.current[chapterId];
        if (pending) {
          clearTimeout(pending);
          delete pendingChapterDeletesRef.current[chapterId];
        }
      }
    });

    return true;
  };

  const handleReorderChapters = async (reorderedChapters: Chapter[]) => {
    if (reorderTimeoutRef.current) {
        clearTimeout(reorderTimeoutRef.current);
    }
    
    reorderTimeoutRef.current = setTimeout(async () => {
        try {
            await api.reorderChapters(projectId, reorderedChapters.map(c => c.id));
        } catch (e) {
            console.error("Failed to save chapter order", e);
            await onDataRefresh(); 
        }
    }, 500);
  };

  const handleQueueChapter = async (chapterId: string, selectedVoice?: string, rebuild: boolean = false) => {
    try {
        // Rebuild: clear existing audio (delete files + reset segments to unprocessed)
        // and force full re-synthesis, mirroring the Studio "Rebuild" action. A plain
        // queue (rebuild=false) preserves existing segment audio and only renders gaps.
        if (rebuild) {
            await api.resetChapter(chapterId);
        }
        await api.addProcessingQueue(projectId, chapterId, 0, selectedVoice || undefined, rebuild);
        await onDataRefresh();
        return true;
    } catch (e) {
        console.error("Failed to enqueue", e);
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
    const liveQueuedChapterIds = new Set(
        Object.values(jobs)
            .filter((j: any) => j.engine !== 'audiobook' && (j.status === 'queued' || j.status === 'waiting_for_resources' || j.status === 'running'))
            .map((j: any) => {
                const stem = j.chapter_file.replace('.txt', '');
                const parts = stem.split('_'); 
                if (parts.length > 1 && !isNaN(Number(parts[parts.length - 1]))) {
                    parts.pop(); 
                }
                return parts.join('_');
            })
    );

    const unprocessed = chapters.filter(c => 
        (c.audio_status === 'unprocessed' || c.audio_status === 'error') && 
        !liveQueuedChapterIds.has(c.id)
    );

    if (unprocessed.length === 0) return { success: false, message: "All chapters are already processed or queued." };

    setSubmitting(true);
    try {
        for (const chap of unprocessed) {
            await api.addProcessingQueue(projectId, chap.id, 0, selectedVoice || undefined);
        }
        await onDataRefresh();
        if (onOpenQueue) {
            onOpenQueue();
        } else {
            navigate('/queue');
        }
        return { success: true };
    } catch (e) {
        console.error("Failed to enqueue all", e);
        return { success: false, message: "Some chapters failed to queue." };
    } finally {
        setSubmitting(false);
    }
  };

  const handleAssembleProject = async (chapterIds: string[]) => {
    setSubmitting(true);
    try {
        await api.assembleProject(projectId, chapterIds);
        await onDataRefresh();
        return true;
    } catch (e) {
        console.error("Assembly failed", e);
        return false;
    } finally {
      setSubmitting(false);
    }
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
