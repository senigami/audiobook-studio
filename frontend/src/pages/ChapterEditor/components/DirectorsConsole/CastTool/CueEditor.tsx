import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import type { PerformanceAnnotation } from '@/types/performanceScript';
import {
  EMOTION_PRESETS,
  PACE_PRESETS,
  PITCH_PRESETS,
  VOLUME_PRESETS,
  cueFormFromPerformance,
  formatCueDisplay,
  isPresetValue,
  performanceFromCueForm,
  type CueFormValues,
  type CuePreset,
} from './cueFormat';
import { SegmentedControl } from './SegmentedControl';

export interface CueEditorAnchor {
  top: number;
  left: number;
  bottom: number;
}

interface CueEditorProps {
  /** The line the cue directs, shown as the editor's subtitle. */
  lineText: string;
  initial: PerformanceAnnotation | null;
  anchor: CueEditorAnchor | null;
  onSave: (performance: PerformanceAnnotation | null) => void;
  onCancel: () => void;
}

const OTHER = '__other__';
const NORMAL = '';

interface PresetFieldProps {
  label: string;
  presets: CuePreset[];
  value: string;
  onChange: (value: string) => void;
}

/**
 * Normal, the presets, then Other with a free-text field passed through
 * verbatim. The Other value is kept apart from the field's value, so arrowing
 * through the presets and back to Other restores it instead of wiping it (#620).
 */
function PresetField({ label, presets, value, onChange }: PresetFieldProps) {
  const [otherOpen, setOtherOpen] = useState(() => !isPresetValue(value, presets));
  const [otherValue, setOtherValue] = useState(() => (isPresetValue(value, presets) ? '' : value));
  const selected = otherOpen ? OTHER : (value || NORMAL);
  const inputId = useId();
  return (
    <div className="cue-editor__field">
      <span className="cue-editor__label">{label}</span>
      <SegmentedControl
        label={label}
        fill
        value={selected}
        onChange={(next) => {
          if (next === OTHER) {
            setOtherOpen(true);
            onChange(otherValue);
            return;
          }
          setOtherOpen(false);
          onChange(next);
        }}
        options={[
          { value: NORMAL, label: 'Normal' },
          ...presets.map((preset) => ({ value: preset.value, label: preset.label })),
          { value: OTHER, label: 'Other' },
        ]}
      />
      {otherOpen && (
        <>
          <label className="sr-only" htmlFor={inputId}>{`${label}, other value`}</label>
          <input
            id={inputId}
            className="cue-editor__input"
            value={value}
            placeholder="Any value, e.g. 0.9x or +10%"
            onChange={(event) => {
              setOtherValue(event.target.value);
              onChange(event.target.value);
            }}
          />
        </>
      )}
    </div>
  );
}

const POPOVER_WIDTH = 320;
const POPOVER_GAP = 8;

/**
 * Performance Cue editor: emotion (primary and intensity), delivery (pace,
 * pitch, volume with presets and Other, pauses) and an acting note, saved as
 * the canonical performance block on the line. Saving with every field empty
 * removes the cue. Opens beside the line it directs.
 */
export function CueEditor({ lineText, initial, anchor, onSave, onCancel }: CueEditorProps) {
  const [form, setForm] = useState<CueFormValues>(() => cueFormFromPerformance(initial));
  const [emotionOther, setEmotionOther] = useState(() => Boolean(form.emotion) && !EMOTION_PRESETS.includes(form.emotion));
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const emotionId = useId();
  const intensityId = useId();
  const beforeId = useId();
  const afterId = useId();
  const noteId = useId();

  const set = <K extends keyof CueFormValues>(key: K, value: CueFormValues[K]) => setForm((prev) => ({ ...prev, [key]: value }));
  const performance = useMemo(() => performanceFromCueForm(form, initial), [form, initial]);
  const preview = formatCueDisplay(performance);

  useFocusTrap(dialogRef, true);

  useEffect(() => {
    dialogRef.current?.querySelector<HTMLElement>('select, input, button:not(.cue-editor__close)')?.focus();
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onCancel();
      }
    };
    // Capture, so Esc closes the editor before the workspace sees it.
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [onCancel]);

  const position = useMemo(() => {
    if (!anchor || typeof window === 'undefined') return undefined;
    const left = Math.max(POPOVER_GAP, Math.min(anchor.left, window.innerWidth - POPOVER_WIDTH - POPOVER_GAP));
    return { top: anchor.bottom + POPOVER_GAP, left };
  }, [anchor]);

  return (
    <dialog
      open
      ref={dialogRef}
      className="cue-editor"
      aria-labelledby={titleId}
      data-testid="cue-editor"
      style={position}
    >
      <header className="cue-editor__header">
        <div className="cue-editor__titles">
          <h2 id={titleId} className="cue-editor__title">Performance cue</h2>
          <p className="cue-editor__subtitle">{lineText}</p>
        </div>
        <button type="button" className="workspace-toolbar__icon-btn cue-editor__close" onClick={onCancel} aria-label="Close cue editor">
          <X size={14} aria-hidden="true" />
        </button>
      </header>

      <div className="cue-editor__group">
        <div className="cue-editor__field">
          <label className="cue-editor__label" htmlFor={emotionId}>Emotion</label>
          <select
            id={emotionId}
            className="cue-editor__input"
            value={emotionOther ? OTHER : form.emotion}
            onChange={(event) => {
              const next = event.target.value;
              if (next === OTHER) {
                setEmotionOther(true);
                set('emotion', '');
                return;
              }
              setEmotionOther(false);
              set('emotion', next);
            }}
          >
            <option value="">None</option>
            {EMOTION_PRESETS.map((emotion) => (
              <option key={emotion} value={emotion}>{emotion.charAt(0).toUpperCase() + emotion.slice(1)}</option>
            ))}
            <option value={OTHER}>Other…</option>
          </select>
          {emotionOther && (
            <input
              aria-label="Emotion, other value"
              className="cue-editor__input"
              value={form.emotion}
              placeholder="e.g. wistful"
              onChange={(event) => set('emotion', event.target.value)}
            />
          )}
        </div>
        {form.emotion.trim() && (
          <div className="cue-editor__field">
            <label className="cue-editor__label" htmlFor={intensityId}>
              Intensity <span className="cue-editor__value">{Math.round(form.intensity * 100)}%</span>
            </label>
            <input
              id={intensityId}
              type="range"
              min={0}
              max={1}
              step={0.1}
              value={form.intensity}
              onChange={(event) => set('intensity', Number(event.target.value))}
            />
          </div>
        )}
      </div>

      <div className="cue-editor__group">
        <PresetField label="Pace" presets={PACE_PRESETS} value={form.pace} onChange={(value) => set('pace', value)} />
        <PresetField label="Pitch" presets={PITCH_PRESETS} value={form.pitch} onChange={(value) => set('pitch', value)} />
        <PresetField label="Volume" presets={VOLUME_PRESETS} value={form.volume} onChange={(value) => set('volume', value)} />
        <div className="cue-editor__pauses">
          <div className="cue-editor__field">
            <label className="cue-editor__label" htmlFor={beforeId}>Pause before (ms)</label>
            <input id={beforeId} className="cue-editor__input" type="number" min={0} step={50} inputMode="numeric" value={form.pauseBeforeMs} onChange={(event) => set('pauseBeforeMs', event.target.value)} />
          </div>
          <div className="cue-editor__field">
            <label className="cue-editor__label" htmlFor={afterId}>Pause after (ms)</label>
            <input id={afterId} className="cue-editor__input" type="number" min={0} step={50} inputMode="numeric" value={form.pauseAfterMs} onChange={(event) => set('pauseAfterMs', event.target.value)} />
          </div>
        </div>
      </div>

      <div className="cue-editor__field">
        <label className="cue-editor__label" htmlFor={noteId}>Acting note</label>
        <input
          id={noteId}
          className="cue-editor__input"
          value={form.actingNote}
          placeholder="e.g. voice catches"
          onChange={(event) => set('actingNote', event.target.value)}
        />
      </div>

      <p className="cue-editor__preview" aria-live="polite" data-testid="cue-editor-preview">
        {preview || 'No cue: the line reads as written.'}
      </p>

      <footer className="cue-editor__actions">
        {initial && (
          <button type="button" className="btn-ghost cue-editor__remove" onClick={() => onSave(null)}>
            Remove cue
          </button>
        )}
        <span className="cue-editor__spacer" />
        <button type="button" className="btn-ghost" onClick={onCancel}>Cancel</button>
        <button type="button" className="btn-primary" onClick={() => onSave(performance)} data-testid="cue-editor-save">
          Save cue
        </button>
      </footer>
    </dialog>
  );
}
