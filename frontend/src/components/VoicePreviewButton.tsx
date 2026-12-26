import React from 'react';
import { Pause, Play } from 'lucide-react';
import { useVoicePreview } from '@/hooks/useVoicePreview';

interface VoicePreviewButtonProps {
  /** The saved sample; the button renders nothing without one. */
  url: string | null | undefined;
  /** The voice or character name, used for the accessible label. */
  name: string;
}

/** Round play/stop button for one voice's saved sample. */
export const VoicePreviewButton: React.FC<VoicePreviewButtonProps> = ({ url, name }) => {
  const preview = useVoicePreview();
  if (!url) return null;
  const playing = preview.isPlaying(url);
  const stop = (event: React.SyntheticEvent) => event.stopPropagation();
  return (
    <button
      type="button"
      className="voice-preview-btn"
      aria-label={`${playing ? 'Stop' : 'Play'} ${name} sample`}
      title={`${playing ? 'Stop' : 'Play'} sample`}
      onPointerDown={stop}
      onMouseDown={stop}
      onClick={(event) => {
        event.stopPropagation();
        preview.toggle(url, name);
      }}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: 28,
        height: 28,
        flexShrink: 0,
        borderRadius: '50%',
        border: '1px solid var(--border)',
        background: 'var(--surface-light)',
        color: 'var(--text-primary)',
        cursor: 'pointer',
        padding: 0,
      }}
    >
      {playing ? <Pause size={13} aria-hidden="true" /> : <Play size={13} aria-hidden="true" />}
    </button>
  );
};
