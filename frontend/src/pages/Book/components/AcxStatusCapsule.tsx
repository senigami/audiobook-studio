import { useEffect, useId, useRef, useState } from 'react';
import { api } from '@/api';
import type { Chapter } from '@/types';
import type { AcxCheck, AcxStatus, ChapterLoudness } from '@/types/finishing';

const STATUS_LABEL: Record<AcxStatus, string> = {
  pass: 'ACX ready',
  warn: 'ACX close',
  fail: 'ACX issues',
  unknown: 'ACX not checked',
};
const VERDICT_LABEL = { pass: 'Pass', warn: 'Close', fail: 'Fail' } as const;
const CHECK_LABEL: Record<AcxCheck['id'], string> = {
  rms: 'Loudness (RMS)',
  peak: 'Peak',
  noise_floor: 'Noise floor',
};

const db = (value: number) => `${value.toLocaleString(undefined, { maximumFractionDigits: 1 })} dB`;

function limitOf(check: AcxCheck): string {
  if (check.min != null && check.max != null) return `${db(check.min)} to ${db(check.max)}`;
  if (check.max != null) return `${db(check.max)} or lower`;
  if (check.min != null) return `${db(check.min)} or higher`;
  return '';
}

interface AcxStatusCapsuleProps {
  chapter: Pick<Chapter, 'id' | 'project_id' | 'title' | 'audio_file_path' | 'acx_status'>;
}

/**
 * A chapter's ACX loudness verdict as a capsule. Opening it shows each
 * measurement beside its limit, measuring the chapter first when nothing is cached.
 */
export function AcxStatusCapsule({ chapter }: AcxStatusCapsuleProps) {
  const [open, setOpen] = useState(false);
  const [loudness, setLoudness] = useState<ChapterLoudness | null>(null);
  const [failed, setFailed] = useState(false);
  const rootRef = useRef<HTMLSpanElement>(null);
  const panelId = useId();
  const status: AcxStatus = loudness?.acx.verdict ?? chapter.acx_status ?? 'unknown';

  // A new render makes what was measured here out of date.
  useEffect(() => {
    setLoudness(null);
    setFailed(false);
  }, [chapter.id, chapter.audio_file_path, chapter.acx_status]);

  useEffect(() => {
    if (!open) return undefined;
    let current = true;
    setFailed(false);
    api.getChapterLoudness(chapter.project_id, chapter.id, chapter.audio_file_path).then(
      (result) => { if (current) setLoudness(result); },
      () => { if (current) setFailed(true); },
    );
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      current = false;
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [open, chapter.project_id, chapter.id, chapter.audio_file_path]);

  return (
    <span
      ref={rootRef}
      className="acx-status"
      onKeyDown={(event) => { if (event.key === 'Escape' && open) { event.stopPropagation(); setOpen(false); } }}
    >
      <button
        type="button"
        className={`acx-status__capsule acx-status__capsule--${status}`}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label={`${STATUS_LABEL[status]}: ${chapter.title}. Show measurements`}
        onClick={(event) => { event.preventDefault(); event.stopPropagation(); setOpen((now) => !now); }}
      >
        {STATUS_LABEL[status]}
      </button>
      {open && (
        <span id={panelId} role="group" aria-label={`ACX measurements for ${chapter.title}`} className="acx-status__panel">
          {failed && <span className="acx-status__note">Couldn’t measure this chapter.</span>}
          {!failed && !loudness && <span className="acx-status__note" role="status">Measuring...</span>}
          {!failed && loudness && loudness.acx.checks.map((check) => (
            <span key={check.id} className="acx-status__row">
              <span className="acx-status__text">
                <span className="acx-status__title">{CHECK_LABEL[check.id]}: {db(check.value)}</span>
                <span className="acx-status__detail">ACX asks for {limitOf(check)}</span>
              </span>
              <span className={`acx-status__capsule acx-status__capsule--${check.verdict}`}>{VERDICT_LABEL[check.verdict]}</span>
            </span>
          ))}
        </span>
      )}
    </span>
  );
}
