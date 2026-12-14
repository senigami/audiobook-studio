/**
 * NumberStepper accessibility additions: aria-describedby wiring and the two
 * focus returns (a step button that reaches its limit, and a save that disables
 * the whole stepper). No mocks: the component under test is rendered for real.
 */
import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { NumberStepper, SettingCard } from '@/pages/Settings/components/SettingsComponents';
import { Layers } from 'lucide-react';

const Stepper: React.FC<{ value: number; max: number; disabled?: boolean; describedBy?: string }> = (props) => (
  <NumberStepper ariaLabel="Cap" min={1} onStep={vi.fn()} {...props} />
);

describe('NumberStepper describedBy', () => {
  it('wires aria-describedby to the input and both buttons', () => {
    render(<Stepper value={2} max={4} describedBy="hint-a error-b" />);
    for (const name of ['Decrease Cap', 'Cap', 'Increase Cap']) {
      expect(screen.getByLabelText(name)).toHaveAttribute('aria-describedby', 'hint-a error-b');
    }
  });
});

describe('NumberStepper focus', () => {
  it('moves focus to the input when the focused increase button reaches the max', () => {
    const { rerender } = render(<Stepper value={1} max={2} />);
    const inc = screen.getByLabelText('Increase Cap');
    inc.focus();
    expect(inc).toHaveFocus();

    rerender(<Stepper value={2} max={2} />);

    expect(screen.getByLabelText('Increase Cap')).toBeDisabled();
    expect(screen.getByLabelText('Cap')).toHaveFocus();
  });

  it('moves focus to the input when a poll lowers the max under the focused increase button', () => {
    const { rerender } = render(<Stepper value={2} max={3} />);
    screen.getByLabelText('Increase Cap').focus();

    rerender(<Stepper value={2} max={2} />);

    expect(screen.getByLabelText('Cap')).toHaveFocus();
  });

  it('returns focus to the input after a save that disabled the stepper', () => {
    const { rerender } = render(<Stepper value={1} max={4} />);
    screen.getByLabelText('Cap').focus();

    rerender(<Stepper value={1} max={4} disabled />);
    // jsdom keeps focus on a disabled input; a browser drops it to <body>, so
    // simulate that by focusing the body explicitly.
    document.body.tabIndex = -1;
    document.body.focus();
    expect(document.body).toHaveFocus();
    rerender(<Stepper value={1} max={4} />);

    expect(screen.getByLabelText('Cap')).toHaveFocus();
  });

  it('decrement steps by one even when the max was lowered below the value', () => {
    const onStep = vi.fn();
    render(<NumberStepper ariaLabel="Cap" min={1} max={1} value={4} onStep={onStep} />);
    screen.getByLabelText('Decrease Cap').click();
    expect(onStep).toHaveBeenCalledWith(3);
  });

  it('does not take focus when it was elsewhere before the save', () => {
    const { rerender } = render(
      <>
        <button type="button">Elsewhere</button>
        <Stepper value={1} max={4} />
      </>
    );
    screen.getByText('Elsewhere').focus();

    rerender(
      <>
        <button type="button">Elsewhere</button>
        <Stepper value={1} max={4} disabled />
      </>
    );
    rerender(
      <>
        <button type="button">Elsewhere</button>
        <Stepper value={1} max={4} />
      </>
    );

    expect(screen.getByText('Elsewhere')).toHaveFocus();
  });
});

