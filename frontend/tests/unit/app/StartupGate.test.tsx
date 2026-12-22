import { render, screen, fireEvent } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { StartupGate } from '@/app/StartupGate';

const base = { hasInitialData: false, startupMessage: 'Starting voice engine', onRetry: vi.fn() };

describe('StartupGate', () => {
  it('renders nothing once loading clears', () => {
    const { container } = render(<StartupGate {...base} loading={false} error={null} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows skeleton rows shaped like the library while loading', () => {
    render(<StartupGate {...base} loading error={null} />);
    expect(screen.getByText('Library')).toBeInTheDocument();
    expect(screen.getAllByTestId('startup-skeleton-row')).toHaveLength(3);
  });

  it('keeps the error indicator and retry button when startup fails', () => {
    const onRetry = vi.fn();
    render(<StartupGate {...base} onRetry={onRetry} loading error="offline" />);
    expect(screen.getByTestId('startup-error-indicator')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('startup-retry-button'));
    expect(onRetry).toHaveBeenCalled();
  });
});
