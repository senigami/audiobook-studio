import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Copy, Eye, EyeOff } from 'lucide-react';
import { api } from '@/api';
import { SettingsGroup, SettingsRow, ToggleButton } from '@/pages/Settings/components/SettingsComponents';
import { ConfirmModal } from '@/components/overlays/ConfirmModal';
import { StatusCapsule } from '@/components/ui/StatusCapsule';
import { describeProbe, type ProbeResult } from '@/pages/Integrations/components/externalApiProbe';

interface ExternalApiCardProps {
  onShowNotification?: (message: string) => void;
}

/** Switch for the external /api/v1/tts API, with its access key (masked until revealed). */
export const ExternalApiCard: React.FC<ExternalApiCardProps> = ({ onShowNotification }) => {
  const [loaded, setLoaded] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [saving, setSaving] = useState(false);
  const [key, setKey] = useState<string | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [confirmingRegenerate, setConfirmingRegenerate] = useState(false);
  const [probe, setProbe] = useState<ProbeResult>('checking');
  const notify = onShowNotification ?? (() => undefined);

  // The Try it row reports what the server answers right now, so it can never
  // disagree with the switch. The probe carries no key. Only the newest probe
  // may set the capsule: an older answer landing late (from before a switch
  // flip) is dropped.
  const probeSeq = useRef(0);
  const runProbe = useCallback(async () => {
    const seq = ++probeSeq.current;
    setProbe('checking');
    let result: ProbeResult;
    try {
      result = await api.probeTtsApi();
    } catch {
      result = 'no-answer';
    }
    if (seq === probeSeq.current) setProbe(result);
  }, []);

  const loadKey = useCallback(async () => {
    try {
      setKey(await api.fetchTtsApiKey());
    } catch {
      setKey(null);
    }
  }, []);

  useEffect(() => {
    let live = true;
    api.fetchTtsApiStatus()
      .then((status) => {
        if (!live) return;
        setEnabled(status.enabled);
        setLoaded(true);
        if (status.enabled) void loadKey();
      })
      .catch(() => { if (live) setLoaded(true); });
    void runProbe();
    return () => { live = false; probeSeq.current += 1; };
  }, [loadKey, runProbe]);

  const toggle = async () => {
    const next = !enabled;
    setSaving(true);
    try {
      await api.setTtsApiEnabled(next);
      setEnabled(next);
      setRevealed(false);
      if (next) await loadKey();
    } catch {
      notify(next ? "Couldn't turn on the API. It is still off." : "Couldn't turn off the API. It is still on.");
    } finally {
      setSaving(false);
      void runProbe();
    }
  };

  const copy = async () => {
    try {
      const value = key || (await api.fetchTtsApiKey());
      if (!value) throw new Error('no key');
      await navigator.clipboard.writeText(value);
      notify('Key copied');
    } catch {
      notify("Couldn't copy the key.");
    }
  };

  const regenerate = async () => {
    setConfirmingRegenerate(false);
    try {
      setKey(await api.regenerateTtsApiKey());
      notify('New key made. The old key no longer works.');
    } catch {
      notify("Couldn't make a new key. The old key still works.");
    }
  };

  const probeView = describeProbe(probe);
  const masked = '\u2022\u2022\u2022\u2022 \u2022\u2022\u2022\u2022 \u2022\u2022\u2022\u2022';

  // An Outside apps pane group (M5): the switch, the key with Show, Copy and
  // Reset, and the status row; the developer guide lives on the docs site.
  return (
    <>
      <SettingsGroup
        id="external-api"
        title="Access"
        footnote={enabled ? (
          <>
            Reset makes a new key and stops the old one. To try it from a terminal:
            <code data-testid="api-try-it-curl" className="outside-apps__curl">
              {`curl -H "Authorization: Bearer <key>" \\\n  ${window.location.origin}/api/v1/tts/engines`}
            </code>
          </>
        ) : undefined}
      >
        <SettingsRow
          title="Allow outside apps"
          description={enabled
            ? 'Other apps can send text to Studio for speech at /api/v1/tts. Changes apply at once.'
            : 'Other apps can send text to Studio for speech at /api/v1/tts. Turning this on makes a key; every request needs it.'}
          control={<ToggleButton ariaLabel="Allow outside apps" enabled={enabled} busy={saving || !loaded} onClick={toggle} />}
        />
        {enabled && (
          <SettingsRow
            title="Access key"
            description={
              <span data-testid="api-key-value" className="outside-apps__key">
                {revealed && key ? key : masked}
              </span>
            }
            control={
              <>
                <button type="button" className="settings-row-btn" aria-pressed={revealed} onClick={() => setRevealed((v) => !v)}>
                  {revealed ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
                  {revealed ? 'Hide' : 'Show'}
                </button>
                <button type="button" className="settings-row-btn" onClick={copy}>
                  <Copy size={14} aria-hidden="true" /> Copy key
                </button>
                <button type="button" className="settings-row-btn" onClick={() => setConfirmingRegenerate(true)}>
                  Reset key
                </button>
              </>
            }
          />
        )}
        <SettingsRow
          title="Status"
          description="What a caller with no key gets from GET /api/v1/tts/engines"
          control={
            <div aria-live="polite">
              <StatusCapsule tone={probeView.tone} testId="api-try-it-status">{probeView.label}</StatusCapsule>
            </div>
          }
        />
      </SettingsGroup>
      <ConfirmModal
        isOpen={confirmingRegenerate}
        title="Reset key"
        message="Make a new key? Apps using the old key stop working."
        confirmText="Reset key"
        onConfirm={() => { void regenerate(); }}
        onCancel={() => setConfirmingRegenerate(false)}
      />
    </>
  );
};
