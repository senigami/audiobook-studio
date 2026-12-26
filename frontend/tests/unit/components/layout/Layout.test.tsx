import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Layout } from '@/components/layout/Layout';
import { createStudioShellState } from '@/app/layout/StudioShell';

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="pathname">{location.pathname}</div>;
}

describe('Layout', () => {
  const defaultProps = {
    children: <div>Content</div>,
  };

  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-theme');
  });

  afterEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-theme');
  });

  it('uses shell state to keep project surfaces mapped to the visible library tab', () => {
    const shellState = createStudioShellState({
      pathname: '/project/p123',
      loading: false,
      connected: true,
      isReconnecting: false,
    });

    render(
      <MemoryRouter initialEntries={['/project/p123']}>
        <Layout {...defaultProps} shellState={shellState} />
      </MemoryRouter>,
    );

    const rail = screen.getByRole('navigation', { name: 'Primary' });
    expect(within(rail).getByRole('button', { name: 'Library' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByTestId('layout-root')).toHaveAttribute('data-shell-hydration', 'ready');
  });

  it('burger button toggles nav open state', async () => {
    render(
      <MemoryRouter>
        <Layout {...defaultProps} />
      </MemoryRouter>,
    );

    const burger = screen.getByRole('button', { name: /Open navigation/i });
    expect(burger.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(burger);
    expect(burger.getAttribute('aria-expanded')).toBe('true');
    expect(await screen.findByRole('dialog', { name: 'Mobile navigation' })).toBeTruthy();

    fireEvent.click(burger);
    expect(burger.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('dialog', { name: 'Mobile navigation' })).toBeNull();
  });

  it('mobile nav backdrop click closes the drawer', async () => {
    render(
      <MemoryRouter>
        <Layout {...defaultProps} />
      </MemoryRouter>,
    );

    const burger = screen.getByRole('button', { name: /Open navigation/i });
    fireEvent.click(burger);
    expect(burger.getAttribute('aria-expanded')).toBe('true');
    expect(await screen.findByRole('dialog', { name: 'Mobile navigation' })).toBeTruthy();

    const backdrop = document.querySelector('.mobile-nav-backdrop');
    expect(backdrop).toBeTruthy();

    fireEvent.click(backdrop!);
    expect(burger.getAttribute('aria-expanded')).toBe('false');
    expect(document.querySelector('.mobile-nav-backdrop')).toBeNull();
    expect(screen.queryByRole('dialog', { name: 'Mobile navigation' })).toBeNull();
  });

  it('uses shell state to mark the General settings pane as the active item', () => {
    const shellState = createStudioShellState({
      pathname: '/settings/general',
      loading: false,
      connected: true,
      isReconnecting: false,
    });

    render(
      <MemoryRouter initialEntries={['/settings/general']}>
        <Layout {...defaultProps} shellState={shellState} />
      </MemoryRouter>,
    );

    const rail = screen.getByRole('navigation', { name: 'Primary' });
    expect(within(rail).getByRole('button', { name: 'General' })).toHaveAttribute('aria-current', 'page');
  });

  it('navigates home when the brand button is clicked', async () => {
    render(
      <MemoryRouter initialEntries={['/voices']}>
        <LocationProbe />
        <Layout {...defaultProps} />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('button', { name: /Audiobook Studio home/i }));

    expect(await screen.findByTestId('pathname')).toHaveTextContent('/');
  });
});
