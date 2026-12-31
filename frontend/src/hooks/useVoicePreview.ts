import { loadAndPlay, pause, usePlayerBus } from '@/store/playerBus';

/**
 * Plays a voice's saved sample on the shared player bus. One preview at a
 * time: starting another replaces the first, and pressing play again on the
 * one that is playing stops it.
 */
export function useVoicePreview() {
  const bus = usePlayerBus();
  const isPlaying = (url: string | null | undefined) =>
    Boolean(url) && bus.scope === 'preview' && bus.audioUrl === url && bus.playing;
  const toggle = (url: string | null | undefined, title: string) => {
    if (!url) return;
    if (isPlaying(url)) {
      pause();
      return;
    }
    loadAndPlay({ scope: 'preview', title, subtitle: 'Voice preview', audioUrl: url });
  };
  return { isPlaying, toggle };
}
