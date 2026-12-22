import React, { useCallback, useEffect, useState } from 'react';
import { Plug, KeyRound, Copy, Eye, EyeOff, RefreshCw } from 'lucide-react';
import { api } from '@/api';
import { SettingCard, ToggleButton } from '@/pages/Settings/components/SettingsComponents';
import { ConfirmModal } from '@/components/overlays/ConfirmModal';

interface ExternalApiCardProps {
  onShowNotification?: (message: string) => void;
}

const buttonStyle: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '0.35rem',
  padding: '0.4rem 0.75rem',
  borderRadius: '10px',
  border: '1px solid var(--border)',
  background: 'var(--surface)',
  color: 'var(--text-primary)',
  fontSize: '0.85rem',
  cursor: 'pointer',
};

/** Switch for the external /api/v1/tts API, with its access key (masked until revealed). */
export const ExternalApiCard: React.FC<ExternalApiCardProps> = ({ onShowNotification }) => {
  const [loaded, setLoaded] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [saving, setSaving] = useState(false);
  const [key, setKey] = useState<string | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [confirmingRegenerate, setConfirmingRegenerate] = useState(false);
  const notify = onShowNotification ?? (() => undefined);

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
    return () => { live = false; };
  }, [loadKey]);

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

  const masked = '\u2022\u2022\u2022\u2022 \u2022\u2022\u2022\u2022 \u2022\u2022\u2022\u2022';

  return (
    <section aria-labelledby="external-api-title" style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
      <h2 id="external-api-title" style={{ margin: 0, fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
        External API
      </h2>
      <SettingCard
        icon={Plug}
        title="Allow outside apps"
        description={enabled
          ? 'Other apps can send text to Studio at /api/v1/tts. Changes apply at once. No restart.'
          : 'Other apps can send text to Studio at /api/v1/tts. Turning this on makes a key for you. Off by default; a key is always required.'}
        action={<ToggleButton enabled={enabled} busy={saving || !loaded} onClick={toggle} />}
      />
      {enabled && (
        <SettingCard
          icon={KeyRound}
          title="Access key"
          description="Send it as a Bearer token: Authorization: Bearer <key>"
          hint={
            <p data-testid="api-key-value" style={{ margin: '0.35rem 0 0 0', fontFamily: 'var(--font-mono, monospace)', fontSize: '0.85rem', color: 'var(--text-primary)', wordBreak: 'break-all' }}>
              {revealed && key ? key : masked}
            </p>
          }
          action={
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              <button
                type="button"
                style={buttonStyle}
                aria-pressed={revealed}
                onClick={() => setRevealed((v) => !v)}
              >
                {revealed ? <EyeOff size={14} /> : <Eye size={14} />}
                {revealed ? 'Hide' : 'Show'}
              </button>
              <button type="button" style={buttonStyle} onClick={copy}>
                <Copy size={14} /> Copy key
              </button>
              <button type="button" style={{ ...buttonStyle, color: 'var(--error)' }} onClick={() => setConfirmingRegenerate(true)}>
                <RefreshCw size={14} /> Regenerate key
              </button>
            </div>
          }
        />
      )}
      {enabled && (
        <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: '0.8rem' }}>
          Regenerating makes a new key and revokes the old one. Apps using the old key stop working.
        </p>
      )}
      <ConfirmModal
        isOpen={confirmingRegenerate}
        title="Regenerate key"
        message="Make a new key? Apps using the old key stop working."
        confirmText="Regenerate key"
        onConfirm={() => { void regenerate(); }}
        onCancel={() => setConfirmingRegenerate(false)}
      />
    </section>
  );
};
