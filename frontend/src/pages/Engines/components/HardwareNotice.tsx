/**
 * HardwareNotice (#365): one note at the top of the Engines page when the
 * backend reports the host cannot run local engines well. The backend picks
 * the notice code; this component never looks at engine ids.
 */
import React, { useEffect, useState } from 'react';
import { api } from '@/api';

type Notice = 'intel_mac' | 'no_gpu';

const COPY: Record<Notice, { title: string; body: string; tone: 'warning' | 'info'; glyph: string }> = {
  intel_mac: {
    title: 'Intel Macs are not supported',
    body: 'This Mac has an Intel processor. XTTS needs Apple Silicon or a PC with an NVIDIA card. You can still use cloud engines like ElevenLabs.',
    tone: 'warning',
    glyph: '!',
  },
  no_gpu: {
    title: 'Running on the processor',
    body: 'No supported graphics card found. XTTS will run on the processor, which is much slower. Cloud engines like ElevenLabs are unaffected.',
    tone: 'info',
    glyph: 'i',
  },
};

export const HardwareNotice: React.FC = () => {
  const [notice, setNotice] = useState<Notice | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const hw = await api.fetchSystemHardware();
        if (!cancelled && (hw?.notice === 'intel_mac' || hw?.notice === 'no_gpu')) setNotice(hw.notice);
      } catch {
        // No notice when the hardware report is unavailable.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (!notice) return null;
  const c = COPY[notice];
  const warn = c.tone === 'warning';
  return (
    <div
      role="note"
      data-testid="hardware-notice"
      data-notice={notice}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: '12px',
        padding: '10px 14px',
        minHeight: '52px',
        background: 'var(--surface)',
        border: '1px solid var(--hairline)',
        borderRadius: '10px',
      }}
    >
      <span
        aria-hidden="true"
        style={{
          width: '30px',
          height: '30px',
          borderRadius: '8px',
          flex: 'none',
          display: 'grid',
          placeItems: 'center',
          fontWeight: 700,
          fontSize: 'var(--type-caption)',
          background: warn ? 'var(--warning-tint-bg)' : 'var(--accent-tint-bg)',
          color: warn ? 'var(--warning-text)' : 'var(--action-primary)',
        }}
      >
        {c.glyph}
      </span>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontWeight: 600, fontSize: 'var(--type-body)', color: 'var(--text-primary)' }}>{c.title}</div>
        <div style={{ fontSize: 'var(--type-callout)', color: 'var(--text-muted)' }}>{c.body}</div>
      </div>
    </div>
  );
};
