import React, { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import type { LocalInsights, TtsEngine } from '@/types';
import { api } from '@/api';
import { SettingsGroup, SettingsRow } from '@/pages/Settings/components/SettingsComponents';

const formatDuration = (seconds: number): string => {
  const totalMinutes = Math.max(0, Math.round(seconds / 60));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m`;
};

const plural = (count: number, noun: string): string => `${count.toLocaleString()} ${noun}${count === 1 ? '' : 's'}`;

/**
 * Insights pane: what this install has produced. Every figure comes from the
 * local databases through one request to this machine's own server.
 */
export const InsightsSettingsPanel: React.FC<{ engines?: TtsEngine[] }> = ({ engines = [] }) => {
  const [insights, setInsights] = useState<LocalInsights | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api.fetchInsights()
      .then((data) => { if (!cancelled) setInsights(data); })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, []);

  if (failed) {
    return <p className="inset-footnote" role="alert">Insights could not be read. Open this pane again to retry.</p>;
  }
  if (!insights) {
    return (
      <div className="settings-loading" role="status">
        <RefreshCw size={20} className="spin" aria-hidden="true" />
        <p>Adding things up...</p>
      </div>
    );
  }

  const { library, render_speed: speeds, voices } = insights;
  const engineName = (id: string): string => engines.find((engine) => engine.engine_id === id)?.display_name || id;
  const windowNote = `From renders in the last ${insights.sample_window_days} days.`;

  return (
    <>
      <SettingsGroup
        id="insights-produced"
        title="Produced"
        footnote="Counted from the rendered chapters in your library. Worked out on this computer; nothing is sent anywhere."
      >
        <SettingsRow title="Audio" control={<span className="settings-value">{formatDuration(library.audio_seconds)}</span>} />
        <SettingsRow title="Words" control={<span className="settings-value">{library.words_rendered.toLocaleString()}</span>} />
        <SettingsRow
          title="Chapters rendered"
          description={plural(library.books, 'book')}
          control={<span className="settings-value">{library.chapters_rendered.toLocaleString()} of {library.chapters.toLocaleString()}</span>}
        />
      </SettingsGroup>

      <SettingsGroup id="insights-speed" title="Render speed" footnote={windowNote}>
        {speeds.length === 0 ? (
          <SettingsRow title="No renders yet" description="Speed appears here after the first render." />
        ) : speeds.map((speed) => (
          <SettingsRow
            key={speed.engine}
            title={engineName(speed.engine)}
            description={`${plural(speed.renders, 'render')} · ${formatDuration(speed.audio_seconds)} of audio`}
            control={
              <span className="settings-value">
                {speed.speed_ratio === null ? 'Not measured' : `${speed.speed_ratio.toLocaleString()}× real time`}
              </span>
            }
          />
        ))}
      </SettingsGroup>

      <SettingsGroup id="insights-voices" title="Voice usage" footnote={windowNote}>
        {voices.length === 0 ? (
          <SettingsRow title="No voices used yet" description="Voices appear here after they render something." />
        ) : voices.map((voice) => (
          <SettingsRow
            key={voice.voice}
            title={voice.voice}
            description={`${plural(voice.renders, 'render')} · ${plural(voice.words, 'word')}`}
            control={<span className="settings-value">{formatDuration(voice.audio_seconds)}</span>}
          />
        ))}
      </SettingsGroup>
    </>
  );
};
