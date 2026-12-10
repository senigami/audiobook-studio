import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { SystemResourceStrip } from '@/pages/Activity/components/SystemResourceStrip';
import type { SystemResourceSample } from '@/hooks/useSystemResourceSamples';

function makeSample(overrides: Partial<SystemResourceSample> = {}): SystemResourceSample {
  return {
    t: Date.now(),
    cpuPct: 42,
    ramUsedGB: 7.2,
    ramTotalGB: 16,
    vramUsedGB: 3.1,
    vramTotalGB: 8,
    ...overrides,
  };
}

describe('SystemResourceStrip', () => {
  it('applies hot (error) styling when pct >= 90 sustained for 2+ samples', () => {
    const samples: SystemResourceSample[] = [
      makeSample({ cpuPct: 40 }),
      makeSample({ cpuPct: 95 }),
      makeSample({ cpuPct: 96 }),
    ];

    render(<SystemResourceStrip samples={samples} hasVram={false} loading={false} />);

    const cpuValue = screen.getByText('96%');
    expect(cpuValue).toHaveStyle({ color: 'var(--error)' });
  });

  it('applies elevated (not sustained-hot) styling for a single high sample >= 70', () => {
    const samples: SystemResourceSample[] = [
      makeSample({ cpuPct: 40 }),
      makeSample({ cpuPct: 95 }),
    ];

    render(<SystemResourceStrip samples={samples} hasVram={false} loading={false} />);

    const cpuValue = screen.getByText('95%');
    expect(cpuValue).toHaveStyle({ color: 'var(--warning-text-strong)' });
  });

  it('renders sparkline svgs with aria-hidden', () => {
    const { container } = render(<SystemResourceStrip samples={[makeSample()]} hasVram loading={false} />);

    const svgs = container.querySelectorAll('svg');
    expect(svgs.length).toBeGreaterThan(0);
    svgs.forEach((svg) => {
      expect(svg.getAttribute('aria-hidden')).toBe('true');
    });
  });

  it('includes visually-hidden accessible text per row', () => {
    const { container } = render(<SystemResourceStrip samples={[makeSample({ cpuPct: 42 })]} hasVram loading={false} />);

    const hidden = container.querySelectorAll('.sr-only');
    const texts = Array.from(hidden).map((el) => el.textContent);
    expect(texts.some((t) => t?.includes('CPU: 42 percent'))).toBe(true);
  });

  it('meter fill re-renders to a new width as the trailing sample changes (CSS transition animates the change)', () => {
    const { container, rerender } = render(
      <SystemResourceStrip samples={[makeSample({ cpuPct: 20 })]} hasVram={false} loading={false} />
    );
    const fillBefore = container.querySelector('.system-resource-strip__meter-fill') as HTMLElement;
    expect(fillBefore.style.width).toBe('20%');

    rerender(<SystemResourceStrip samples={[makeSample({ cpuPct: 20 }), makeSample({ cpuPct: 65 })]} hasVram={false} loading={false} />);
    const fillAfter = container.querySelector('.system-resource-strip__meter-fill') as HTMLElement;
    expect(fillAfter.style.width).toBe('65%');
  });
});
