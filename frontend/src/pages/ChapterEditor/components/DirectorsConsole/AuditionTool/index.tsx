import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AudioLines, Loader2, Pause, Play } from 'lucide-react';
import { useParams } from 'react-router-dom';
import type { DirectorsTool } from '../types';
import { api, type AuditionResult } from '@/api';
import { useBookDataContext } from '@/pages/Book/BookDataContext';
import { ConfirmModal } from '@/components/overlays/ConfirmModal';
import { StatusCapsule } from '@/components/ui/StatusCapsule';
import { SettingsGroup, SettingsRow } from '@/pages/Settings/components/SettingsComponents';
import { isStageDirection } from '@/pages/ChapterEditor/castBrush';
import { usePlayerBus, loadAndPlay, pause } from '@/store/playerBus';
import { getVoiceProfileEngine } from '@/utils/voiceProfiles';
import { InspectorContent } from '../WorkspaceContext';
import { useChapterScript } from '../useChapterScript';

const MIN_VOICES = 2;
const MAX_VOICES = 4;
const MAX_LINE_CHARS = 500;
const POLL_INTERVAL_MS = 2000;
// A first render can include loading the voice model.
const POLL_TIMEOUT_MS = 120000;

type TakeState = 'rendering' | 'ready' | 'failed';
// What was on screen when Audition was clicked: everything after uses this.
interface AuditionRequest { lineId: string; lineNumber: number; text: string; voices: string[] }
interface Take extends AuditionResult { state: TakeState; lineId: string; lineNumber: number }

/**
 * Audition: hear one line of the chapter in two to four voices, then give the
 * line the voice that won. The renders are scratch previews; the chapter's own
 * audio is not touched until the line is rendered in the usual way.
 */
const AuditionToolBody: React.FC = () => {
  const { speakerProfiles, engines = [] } = useBookDataContext();
  const { chapterId } = useParams<{ chapterId?: string }>();
  const { script, reload } = useChapterScript(chapterId || null);
  const playerBus = usePlayerBus();

  const lines = useMemo(
    () => (script?.spans ?? []).filter((span) => !isStageDirection(span) && span.text.trim()),
    [script],
  );
  const [lineId, setLineId] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  const [takes, setTakes] = useState<Take[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [cloud, setCloud] = useState<{ voices: string[]; request: AuditionRequest } | null>(null);

  const line = lines.find((span) => span.id === lineId) ?? null;
  const lineNumber = line ? lines.indexOf(line) + 1 : 0;
  const tooLong = Boolean(line && line.text.trim().length > MAX_LINE_CHARS);
  const canAudition = Boolean(line) && !tooLong && chosen.length >= MIN_VOICES && !busy;

  // A run id, so an answer for an earlier audition never marks a later one.
  const runRef = useRef(0);
  const timersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  const stopPolling = () => {
    runRef.current += 1;
    timersRef.current.forEach(clearTimeout);
    timersRef.current = [];
  };
  useEffect(() => stopPolling, []);
  useEffect(() => {
    stopPolling();
    setLineId(null);
    setTakes([]);
    setCloud(null);
    setMessage(null);
  }, [chapterId]);

  const usesCloud = (profileName: string): boolean => {
    const engineId = getVoiceProfileEngine(speakerProfiles.find((profile) => profile.name === profileName));
    return Boolean(engines.find((engine) => engine.engine_id === engineId)?.cloud);
  };

  // The takes belong to the line they were rendered from, so they go with it.
  const pickLine = (id: string) => {
    if (id !== lineId) {
      stopPolling();
      setTakes([]);
    }
    setLineId(id);
    setMessage(null);
  };

  const toggleVoice = (name: string) => {
    setChosen((current) => {
      if (current.includes(name)) return current.filter((item) => item !== name);
      return current.length >= MAX_VOICES ? current : [...current, name];
    });
  };

  const markTake = (jobId: string, state: TakeState) =>
    setTakes((current) => current.map((take) => (take.job_id === jobId ? { ...take, state } : take)));

  const watch = (started: AuditionResult[]) => {
    const run = runRef.current;
    const startedAt = Date.now();
    const waiting = new Set(started.map((take) => take.job_id));
    const tick = async () => {
      if (run !== runRef.current) return;
      try {
        const queue = await api.getProcessingQueue();
        if (run !== runRef.current) return;
        for (const jobId of [...waiting]) {
          const status = Array.isArray(queue) ? queue.find((item) => item?.id === jobId)?.status : undefined;
          if (status === 'done') { waiting.delete(jobId); markTake(jobId, 'ready'); }
          else if (status === 'failed' || status === 'cancelled') { waiting.delete(jobId); markTake(jobId, 'failed'); }
        }
      } catch {
        if (run !== runRef.current) return;
      }
      if (waiting.size === 0) return;
      if (Date.now() - startedAt > POLL_TIMEOUT_MS) {
        waiting.forEach((jobId) => markTake(jobId, 'failed'));
        setMessage('Some voices took too long. Look in the queue for what happened.');
        return;
      }
      timersRef.current.push(setTimeout(tick, POLL_INTERVAL_MS));
    };
    timersRef.current.push(setTimeout(tick, POLL_INTERVAL_MS));
  };

  const audition = async (request: AuditionRequest, allowCloud: boolean) => {
    stopPolling();
    const run = runRef.current;
    setBusy(true);
    setMessage(null);
    setCloud(null);
    setTakes([]);
    try {
      const answer = await api.auditionLine(request.text, request.voices, allowCloud);
      // Another line was picked while this was on its way.
      if (run !== runRef.current) return;
      if (answer.status === 'confirm_cloud') {
        setCloud({ voices: answer.cloud_voices, request });
        return;
      }
      setTakes(answer.results.map((result) => (
        { ...result, state: 'rendering', lineId: request.lineId, lineNumber: request.lineNumber }
      )));
      watch(answer.results);
    } catch (error) {
      if (run !== runRef.current) return;
      setMessage(error instanceof Error && error.message ? error.message : 'The audition could not start.');
    } finally {
      setBusy(false);
    }
  };

  const assignVoice = async (take: Take) => {
    const heard = lines.find((span) => span.id === take.lineId);
    if (!heard || !chapterId || !script) return;
    setBusy(true);
    try {
      await api.saveScriptAssignments(chapterId, {
        assignments: [{ span_ids: [heard.id], character_id: heard.character_id, speaker_profile_name: take.voice }],
        base_revision_id: script.base_revision_id,
      });
      await reload();
      setMessage(`Line ${take.lineNumber} now uses ${take.voice}. Render the chapter to hear it there.`);
    } catch (error) {
      setMessage(error instanceof Error && error.message ? error.message : 'The voice could not be set on that line.');
    } finally {
      setBusy(false);
    }
  };

  const playTake = (take: Take) => {
    const playingThis = playerBus.scope === 'preview' && playerBus.audioUrl === take.audio_url && playerBus.playing;
    if (playingThis) { pause(); return; }
    loadAndPlay({ scope: 'preview', title: take.voice, subtitle: `Audition, line ${take.lineNumber}`, audioUrl: take.audio_url });
  };

  return (
    <div className="audition-tool" data-testid="audition-tool">
      <p className="audition-tool__intro">Choose the line to audition.</p>
      {script && lines.length === 0 ? (
        <p className="audition-tool__intro">This chapter has no spoken lines yet.</p>
      ) : null}
      <ol className="audition-tool__lines">
        {lines.map((span, index) => (
          <li key={span.id}>
            <button
              type="button"
              className="audition-tool__line"
              aria-pressed={span.id === lineId}
              onClick={() => pickLine(span.id)}
            >
              <span className="audition-tool__line-number" aria-hidden="true">{index + 1}</span>
              <span>{span.text}</span>
            </button>
          </li>
        ))}
      </ol>

      <InspectorContent>
        <div className="audition-tool__inspector">
          <SettingsGroup
            id="audition-voices"
            title="Voices to compare"
            footnote={`Choose ${MIN_VOICES} to ${MAX_VOICES}. ${chosen.length} chosen.`}
          >
            {speakerProfiles.length === 0 ? <SettingsRow title="No voices yet" description="Add a voice on the Voices page." /> : null}
            {speakerProfiles.map((profile) => {
              const checked = chosen.includes(profile.name);
              return (
                <label key={profile.name} className="inset-nav-row audition-tool__voice">
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={!checked && chosen.length >= MAX_VOICES}
                    onChange={() => toggleVoice(profile.name)}
                  />
                  <span className="inset-nav-row__text">
                    <span className="inset-nav-row__title">{profile.name}</span>
                  </span>
                  {usesCloud(profile.name) ? (
                    <span className="inset-nav-row__trail"><StatusCapsule tone="neutral">Cloud</StatusCapsule></span>
                  ) : null}
                </label>
              );
            })}
          </SettingsGroup>

          {tooLong ? (
            <p className="inset-footnote" role="status">This line is over {MAX_LINE_CHARS} characters, too long to audition.</p>
          ) : null}
          <button type="button" className="btn-primary audition-tool__start" disabled={!canAudition} onClick={() => {
            if (!line) return;
            void audition({ lineId: line.id, lineNumber, text: line.text.trim(), voices: [...chosen] }, false);
          }}>
            {line ? `Audition line ${lineNumber}` : 'Audition'}
          </button>

          {takes.length > 0 ? (
            <SettingsGroup id="audition-takes" title="Takes" footnote="Takes are previews. They are not added to the chapter.">
              {takes.map((take) => {
                const playingThis = playerBus.scope === 'preview' && playerBus.audioUrl === take.audio_url && playerBus.playing;
                return (
                  <SettingsRow
                    key={take.job_id}
                    title={take.voice}
                    description={take.state === 'rendering' ? 'Rendering...' : take.state === 'failed' ? 'Did not render' : 'Ready'}
                    control={take.state === 'rendering' ? (
                      <Loader2 size={16} className="animate-spin" aria-hidden="true" />
                    ) : take.state === 'ready' ? (
                      <>
                        <button
                          type="button"
                          className="settings-row-btn"
                          aria-label={`${playingThis ? 'Pause' : 'Play'} ${take.voice}`}
                          onClick={() => playTake(take)}
                        >
                          {playingThis ? <Pause size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
                          {playingThis ? 'Pause' : 'Play'}
                        </button>
                        <button
                          type="button"
                          className="settings-row-btn"
                          disabled={busy}
                          aria-label={`Use ${take.voice} for this line`}
                          onClick={() => void assignVoice(take)}
                        >
                          Use
                        </button>
                      </>
                    ) : null}
                  />
                );
              })}
            </SettingsGroup>
          ) : null}
          {message ? <p className="inset-footnote" role="status">{message}</p> : null}
        </div>
      </InspectorContent>

      <ConfirmModal
        isOpen={cloud !== null}
        title="Send this line to a cloud service?"
        message={`${(cloud?.voices ?? []).join(', ')} ${(cloud?.voices ?? []).length === 1 ? 'uses' : 'use'} a cloud engine. The line is sent to that service, which may charge for it.`}
        confirmText="Send and audition"
        isDestructive={false}
        onConfirm={() => { if (cloud) void audition(cloud.request, true); }}
        onCancel={() => setCloud(null)}
      />
    </div>
  );
};

export const AuditionTool: DirectorsTool = {
  id: 'audition',
  label: 'Audition',
  description: 'Audition: hear one line in several voices',
  icon: AudioLines,
  component: AuditionToolBody,
  demoPlaceholder: false,
  group: 'tool',
};
