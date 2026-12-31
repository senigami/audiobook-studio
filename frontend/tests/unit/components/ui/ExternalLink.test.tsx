/**
 * ui/ExternalLink.test.tsx
 *
 * The canonical external-link primitive: a real anchor that opens a new tab
 * safely and says so to assistive technology.
 * Mocks nothing. Does NOT mock ExternalLink.
 */
import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { ExternalLink } from '@/components/ui/ExternalLink';

describe('ExternalLink', () => {
  it('renders a real anchor that opens a new tab without leaking the opener or referrer', () => {
    render(<ExternalLink href="https://example.com/page">Example site</ExternalLink>);
    const link = screen.getByRole('link', { name: /^Example site/ });
    expect(link.tagName).toBe('A');
    expect(link).toHaveAttribute('href', 'https://example.com/page');
    expect(link).toHaveAttribute('target', '_blank');
    const rel = (link.getAttribute('rel') ?? '').split(/\s+/);
    expect(rel).toContain('noopener');
    expect(rel).toContain('noreferrer');
  });

  it('tells assistive technology it opens a new tab and hides the icon', () => {
    const { container } = render(<ExternalLink href="https://example.com/">Example site</ExternalLink>);
    expect(screen.getByRole('link', { name: 'Example site (opens in a new tab)' })).toBeInTheDocument();
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  });
});
