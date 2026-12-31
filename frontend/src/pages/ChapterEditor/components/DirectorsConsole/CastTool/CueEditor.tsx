import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, X } from 'lucide-react';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import type { TtsEngine } from '@/types';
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
import { BUSY_NOTE, cueIgnoredReason, cueNotReadyNote, cuePartialNote } from './cueSupport';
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
  /** The engine reading this line; it says whether a cue will be acted. */
  engine?: TtsEngine | null;
  /** Switches the voice or its engine to the recommended cue setting. */
  onUseRecommended?: () => Promise<void>;
  /** Whether the engine has lines waiting, which a switch of the engine would fail. */
  onCheckBusy?: () => Promise<boolean>;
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

/** The same choices as PresetField, as a menu: Volume has too many for segments. */
function PresetMenu({ label, presets, value, onChange }: PresetFieldProps) {
  const [otherOpen, setOtherOpen] = useState(() => !isPresetValue(value, presets));
  const [otherValue, setOtherValue] = useState(() => (isPresetValue(value, presets) ? '' : value));
  const selectId = useId();
  return (
    <div className="cue-editor__field">
      <label className="cue-editor__label" htmlFor={selectId}>{label}</label>
      <select
        id={selectId}
        className="cue-editor__input"
        value={otherOpen ? OTHER : value}
        onChange={(event) => {
          const next = event.target.value;
          setOtherOpen(next === OTHER);
          onChange(next === OTHER ? otherValue : next);
        }}
      >
        {presets.slice(0, presets.length / 2).map((preset) => <option key={preset.value} value={preset.value}>{preset.label}</option>)}
        <option value={NORMAL}>Normal</option>
        {presets.slice(presets.length / 2).map((preset) => <option key={preset.value} value={preset.value}>{preset.label}</option>)}
        <option value={OTHER}>Other…</option>
      </select>
      {otherOpen && (
        <input
          aria-label={`${label}, other value`}
          className="cue-editor__input"
          value={value}
          placeholder="e.g. murmured"
          onChange={(event) => {
            setOtherValue(event.target.value);
            onChange(event.target.value);
          }}
        />
      )}
    </div>
  );
}

const POPOVER_WIDTH = 360;
const POPOVER_GAP = 8;
const BUSY_RECHECK_MS = 3000;

/**
 * Performance Cue editor: emotion (primary and intensity), delivery (pace,
 * pitch, volume with presets and Other, pauses) and an acting note, saved as
 * the canonical performance block on the line. Saving with every field empty
 * removes the cue. Opens beside the line it directs.
 */
export function CueEditor({ lineText, initial, anchor, onSave, onCancel, engine = null, onUseRecommended, onCheckBusy }: CueEditorProps) {
  // The label being checked; kept here because the engine list may change under the switch.
  const [switching, setSwitching] = useState<string | null>(null);
  const [switchError, setSwitchError] = useState('');
  const [switched, setSwitched] = useState('');
  const [busy, setBusy] = useState(false);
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
  const support = engine?.cue_support;
  const ignored = cueIgnoredReason(engine, performance);
  const partial = cuePartialNote(engine, performance);
  const notReady = cueNotReadyNote(engine);

  // A voice's own setting changes no verification, so only an engine switch can be in the way.
  const engineSwitch = support?.status === 'needs_setting' && !support.voice ? engine?.engine_id : undefined;
  useEffect(() => {
    if (!engineSwitch || !onCheckBusy) return;
    let open = true;
    const check = () => void onCheckBusy().then((value) => { if (open) setBusy(value); }, () => {});
    check();
    // Only while the switch is held back, so it frees itself when the renders end.
    const timer = busy ? window.setInterval(check, BUSY_RECHECK_MS) : undefined;
    return () => { open = false; window.clearInterval(timer); };
  }, [engineSwitch, busy]);

  const switchToRecommended = async () => {
    if (!onUseRecommended) return;
    // The switch button goes away while checking. The dialog itself takes focus, so a second Enter presses nothing.
    dialogRef.current?.focus();
    setSwitching(support?.recommended_label ?? '');
    setSwitchError('');
    const done = `${support?.recommended_label} is on${support?.voice ? ' for this voice' : ''}.`;
    try {
      await onUseRecommended();
      setSwitched(`${done} Lines already rendered keep their old sound until you render them again.`);
    } catch (error) {
      setSwitchError(error instanceof Error && error.message ? error.message : 'Could not switch. Check the Engines page.');
    } finally {
      setSwitching(null);
    }
  };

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

  // Room for one message, kept as it was on opening, so the editor never moves under the mouse.
  const [messageRoom] = useState(() => Math.max(48,
    parseFloat(document.documentElement.style.getPropertyValue('--toast-stack-height')) || 0));
  const position = useMemo(() => {
    if (!anchor || typeof window === 'undefined') return undefined;
    const left = Math.max(POPOVER_GAP, Math.min(anchor.left, window.innerWidth - POPOVER_WIDTH - POPOVER_GAP));
    // The editor is at most 70vh tall, so no lower than this keeps Save on screen.
    const top = Math.max(POPOVER_GAP, Math.min(anchor.bottom + POPOVER_GAP, window.innerHeight * 0.3 - POPOVER_GAP));
    return { '--cue-editor-top': `${top}px`, '--toast-stack-height': `${messageRoom}px`, left } as React.CSSProperties;
  }, [anchor, messageRoom]);

  return (
    <dialog
      open
      ref={dialogRef}
      tabIndex={-1}
      className="cue-editor"
      aria-labelledby={titleId}
      data-testid="cue-editor"
      data-toasts="top"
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

      <div className="cue-editor__fields" data-testid="cue-editor-fields">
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
        <PresetMenu label="Volume" presets={VOLUME_PRESETS} value={form.volume} onChange={(value) => set('volume', value)} />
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

      </div>

      {/* Stays in view while the fields scroll. */}
      <div className="cue-editor__foot">
      <div aria-live="polite" data-testid="cue-editor-support">
        {switching !== null ? (
          <p className="cue-editor__support" role="status">Checking {switching}…</p>
        ) : performance && support && (ignored ? (
          <div className="cue-editor__support is-ignored">
            <p>{ignored}</p>
            {support.status === 'needs_setting' && support.recommended && onUseRecommended && (
              <button type="button" className="cue-editor__switch" disabled={busy && !support.voice} onClick={() => void switchToRecommended()}>
                Use {support.recommended_label}{support.voice ? ' for this voice' : ''}
              </button>
            )}
            {busy && !support.voice && <p>{BUSY_NOTE}</p>}
          </div>
        ) : notReady ? (
          <p className="cue-editor__support is-ignored">{notReady}</p>
        ) : (
          <>
            <p className="cue-editor__support is-acted"><Check size={16} aria-hidden="true" />This voice will act the cue.</p>
            {partial && <p className="cue-editor__support is-ignored">{partial}</p>}
          </>
        ))}
      </div>
      {switched && <p className="cue-editor__support" role="status">{switched}</p>}
      {switchError && <p className="cue-editor__support is-ignored" role="alert">{switchError}</p>}

      <footer className="cue-editor__actions">
        {initial && (
          <button type="button" className="btn-ghost cue-editor__remove" onClick={() => onSave(null)}>
            Remove cue
          </button>
        )}
        <span className="cue-editor__spacer" />
        <button type="button" className="btn-ghost cue-editor__cancel" onClick={onCancel}>Cancel</button>
        <button type="button" className="btn-primary" onClick={() => onSave(performance)} data-testid="cue-editor-save">
          Save cue
        </button>
      </footer>
      </div>
    </dialog>
  );
}
