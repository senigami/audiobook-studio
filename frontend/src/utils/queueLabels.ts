import type { ProcessingQueueItem } from '@/types';
import { formatVoiceEngineLabel } from '@/utils/voiceProfiles';

export function formatQueueContext(job: ProcessingQueueItem, engines: import('@/types').TtsEngine[] = []): string {
  if (!job.project_name) {
    const meta = engines.find(e => e.engine_id === job.engine);
    if (meta) return `${meta.display_name} Synthesis`;

    // #337: the label follows the job kind; engine only names the engine.
    switch (job.kind) {
      case 'voice_test':
        return 'Voice Preview';
      case 'voice_build':
        return 'Voice Build';
      case 'assembly':
        return 'Audiobook Assembly';
      case 'mixed':
        return 'Mixed Engine Synthesis';
      default:
        return job.engine ? `${formatVoiceEngineLabel(job.engine)} Synthesis` : 'Synthesis';
    }
  }

  if ((job.split_part ?? 0) > 0) {
    return `${job.project_name} • Part ${job.split_part + 1}`;
  }

  return job.project_name;
}
