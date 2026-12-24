import React from 'react';
import { AlertCircle, Minus, Plus, TriangleAlert } from 'lucide-react';
import './SettingsComponents.css';

/** Muted explanatory line under a control. Not a live region: polls would make it noisy. */
export const CapHintText: React.FC<{ id: string; children: React.ReactNode }> = ({ id, children }) => (
  <p id={id} style={{ margin: '0.25rem 0 0 0', color: 'var(--text-muted)', fontSize: 'var(--type-caption)', lineHeight: 1.4 }}>
    {children}
  </p>
);

/** Allowed-but-slow note. Polite status, and the icon plus words carry it without color. */
export const CapWarningMessage: React.FC<{ id: string; children: React.ReactNode }> = ({ id, children }) => (
  <div
    id={id}
    role="status"
    style={{
      display: 'flex',
      alignItems: 'flex-start',
      gap: '0.4rem',
      margin: '0.4rem 0 0 0',
      padding: '0.5rem 0.65rem',
      borderRadius: '8px',
      border: '1px solid var(--warning-tint-border)',
      background: 'var(--warning-tint-bg)',
      color: 'var(--warning-text)',
      fontSize: 'var(--type-caption)',
      lineHeight: 1.4,
    }}
  >
    <TriangleAlert size={14} aria-hidden="true" style={{ flexShrink: 0, marginTop: '0.15rem' }} />
    <span>{children}</span>
  </div>
);

/** Inline refusal reason. The icon is a non-color cue next to the words "not saved". */
export const CapRefusalMessage: React.FC<{ id: string; children: React.ReactNode }> = ({ id, children }) => (
  <div
    id={id}
    role="alert"
    style={{
      display: 'flex',
      alignItems: 'flex-start',
      gap: '0.4rem',
      margin: '0.4rem 0 0 0',
      padding: '0.5rem 0.65rem',
      borderRadius: '8px',
      border: '1px solid var(--error-tint-border)',
      background: 'var(--error-tint-bg)',
      color: 'var(--error-text-strong)',
      fontSize: 'var(--type-caption)',
      lineHeight: 1.4,
    }}
  >
    <AlertCircle size={14} aria-hidden="true" style={{ flexShrink: 0, marginTop: '0.15rem' }} />
    <span>{children}</span>
  </div>
);

/**
 * An inset group (design-system.md, inset grouped rows): a sentence-case
 * heading above one rounded group of rows, and an optional footnote under it.
 */
export const SettingsGroup: React.FC<{
  id: string;
  title: string;
  footnote?: React.ReactNode;
  children: React.ReactNode;
  /** Lets a script move focus to the heading (tabIndex -1), e.g. after a view change. */
  focusableHeading?: boolean;
}> = ({ id, title, footnote, children, focusableHeading }) => (
  <section aria-labelledby={`${id}-heading`} className="settings-group">
    <h2 id={`${id}-heading`} className="inset-heading" tabIndex={focusableHeading ? -1 : undefined}>{title}</h2>
    <div className="inset-group">{children}</div>
    {footnote ? <p className="inset-footnote">{footnote}</p> : null}
  </section>
);

/**
 * One settings row, as in macOS System Settings: a title and a plain
 * subtitle on the left, the control on the right. Hints and inline errors go
 * under the subtitle, in the same text column.
 */
export const SettingsRow: React.FC<{
  title: string;
  /** Id for the title, so a control can be named by it (aria-labelledby). */
  titleId?: string;
  description?: React.ReactNode;
  hint?: React.ReactNode;
  leading?: React.ReactNode;
  control?: React.ReactNode;
  testId?: string;
}> = ({ title, titleId, description, hint, leading, control, testId }) => (
  <div className="inset-nav-row inset-nav-row--static" data-testid={testId}>
    {leading}
    <div className="inset-nav-row__text">
      <span className="inset-nav-row__title" id={titleId}>{title}</span>
      {description ? <span className="inset-nav-row__sub">{description}</span> : null}
      {hint}
    </div>
    {control ? <div className="inset-nav-row__trail">{control}</div> : null}
  </div>
);

/**
 * Apple-style switch control (track + knob) for binary settings. Shared by
 * the Settings and Engines pages — a binary setting is a state, not an
 * action, so it renders as a switch rather than a pressable "ON"/"OFF" pill.
 * Accent color is rationed to the "on" position only (Quiet Studio direction).
 * `role="switch"` + `aria-checked` carry the accessible state; there is no
 * visible text label, so callers should keep a `title`/adjacent label for
 * sighted users and rely on aria-checked for tests/assistive tech.
 */
export const ToggleButton: React.FC<{ id?: string; enabled: boolean; busy: boolean; disabled?: boolean; title?: string; ariaLabel?: string; onClick: (e: React.MouseEvent) => void }> = ({ id, enabled, busy, disabled, title, ariaLabel, onClick }) => (
  <button
    id={id}
    type="button"
    role="switch"
    aria-checked={enabled}
    aria-label={ariaLabel}
    disabled={busy || disabled}
    onClick={onClick}
    title={title}
    style={{
      position: 'relative',
      flexShrink: 0,
      width: 44,
      height: 26,
      padding: 0,
      borderRadius: 'var(--radius-round)',
      border: enabled ? 'none' : '1px solid var(--border)',
      background: enabled ? 'var(--action-primary)' : 'var(--surface)',
      cursor: busy || disabled ? 'not-allowed' : 'pointer',
      opacity: busy ? 0.6 : 1,
      transition: 'background 0.15s ease',
    }}
  >
    <span
      style={{
        position: 'absolute',
        top: 2,
        left: enabled ? 20 : 2,
        width: 20,
        height: 20,
        borderRadius: '50%',
        background: '#fff',
        boxShadow: '0 1px 2px rgba(0,0,0,0.3)',
        transition: 'left 0.15s ease',
      }}
    />
  </button>
);

/**
 * Apple-style "- [value] +" numeric stepper. The middle field stays a real,
 * editable text input (so a value can still be typed directly), flanked by
 * icon-only minus/plus buttons that step and clamp to [min, max].
 *
 * Commit semantics are caller-controlled: `onStep` fires immediately (with
 * an already-clamped value) for both button clicks; `onInputChange`/
 * `onInputBlur` mirror a plain <input>'s onChange/onBlur for the typed path,
 * so a caller can choose immediate-commit (only pass onInputChange) or
 * staged-commit-on-blur (pass onInputChange for local display state and
 * onInputBlur to actually persist) without this component knowing which.
 */
export const NumberStepper: React.FC<{
  id?: string;
  ariaLabel: string;
  value: number;
  displayValue?: string;
  min: number;
  max: number;
  step?: number;
  disabled?: boolean;
  onStep: (next: number) => void;
  onInputChange?: (raw: string) => void;
  onInputBlur?: (raw: string) => void;
  /** Space-separated ids of hint or error text, wired to the input and both buttons. */
  describedBy?: string;
}> = ({ id, ariaLabel, value, displayValue, min, max, step = 1, disabled, onStep, onInputChange, onInputBlur, describedBy }) => {
  const [pressed, setPressed] = React.useState<'dec' | 'inc' | null>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const decRef = React.useRef<HTMLButtonElement>(null);
  const incRef = React.useRef<HTMLButtonElement>(null);
  const rootRef = React.useRef<HTMLDivElement>(null);
  const hadFocusRef = React.useRef(false);
  const clamp = (n: number) => Math.min(max, Math.max(min, n));
  const canDecrement = !disabled && value > min;
  const canIncrement = !disabled && value < max;

  // A disabled control drops focus to <body> (WCAG 2.4.3). Hand focus to the
  // input when a focused step button reaches its limit, and give it back to the
  // input once a save that disabled the whole stepper finishes.
  React.useLayoutEffect(() => {
    if (disabled) return;
    const active = document.activeElement;
    if ((!canDecrement && active === decRef.current) || (!canIncrement && active === incRef.current)) {
      inputRef.current?.focus();
    }
  }, [canDecrement, canIncrement, disabled]);

  React.useLayoutEffect(() => {
    const active = document.activeElement;
    if (disabled) {
      hadFocusRef.current = !!rootRef.current && !!active && rootRef.current.contains(active);
      return;
    }
    if (hadFocusRef.current && (!active || active === document.body)) {
      inputRef.current?.focus();
    }
    hadFocusRef.current = false;
  }, [disabled]);

  // A single fused capsule — one continuous control split by hairlines, not
  // three separate floating buttons. Matches Apple's numeric stepper pattern
  // (e.g. the border-width / line-spacing pickers in Pages/Numbers, or
  // Shortcuts' "Repeat" count): one shape, minimal chrome, segments share the
  // outer border instead of each drawing its own.
  const segmentStyle = (enabled: boolean, isPressed: boolean): React.CSSProperties => ({
    display: 'grid',
    placeItems: 'center',
    width: 32,
    height: 32,
    border: 'none',
    background: isPressed ? 'var(--surface-pressed)' : 'transparent',
    color: enabled ? 'var(--text-primary)' : 'var(--text-muted)',
    cursor: enabled ? 'pointer' : 'not-allowed',
  });

  return (
    <div
      ref={rootRef}
      style={{
        display: 'inline-flex',
        flexShrink: 0,
        alignItems: 'stretch',
        borderRadius: 'var(--radius-round)',
        border: '1px solid var(--border)',
        background: 'var(--surface)',
        overflow: 'hidden',
      }}
    >
      <button
        type="button"
        className="number-stepper-segment"
        ref={decRef}
        aria-label={`Decrease ${ariaLabel}`}
        aria-describedby={describedBy}
        disabled={!canDecrement}
        onClick={() => onStep(Math.max(min, value - step))}
        onMouseDown={() => setPressed('dec')}
        onMouseUp={() => setPressed(null)}
        onMouseLeave={() => setPressed(null)}
        style={{ ...segmentStyle(canDecrement, pressed === 'dec'), borderRight: '1px solid var(--border)' }}
      >
        <Minus size={14} strokeWidth={2.5} />
      </button>
      <input
        id={id}
        ref={inputRef}
        type="text"
        inputMode="numeric"
        className="number-stepper-input"
        aria-label={ariaLabel}
        aria-describedby={describedBy}
        disabled={disabled}
        value={displayValue ?? String(value)}
        onChange={(e) => onInputChange?.(e.target.value)}
        onBlur={(e) => onInputBlur?.(e.target.value)}
        style={{
          width: '2.25rem',
          height: 32,
          minHeight: 32,
          textAlign: 'center',
          border: 'none',
          background: 'transparent',
          color: 'var(--text-primary)',
          fontSize: 'var(--type-callout)',
          fontWeight: 800,
        }}
      />
      <button
        type="button"
        className="number-stepper-segment"
        ref={incRef}
        aria-label={`Increase ${ariaLabel}`}
        aria-describedby={describedBy}
        disabled={!canIncrement}
        onClick={() => onStep(clamp(value + step))}
        onMouseDown={() => setPressed('inc')}
        onMouseUp={() => setPressed(null)}
        onMouseLeave={() => setPressed(null)}
        style={{ ...segmentStyle(canIncrement, pressed === 'inc'), borderLeft: '1px solid var(--border)' }}
      >
        <Plus size={14} strokeWidth={2.5} />
      </button>
    </div>
  );
};
