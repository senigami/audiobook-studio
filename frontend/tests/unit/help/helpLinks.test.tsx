import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { IntegrationsPage } from '@/pages/Integrations/IntegrationsPage';
import { WelcomePage } from '@/pages/Welcome/WelcomePage';

describe('links into Help', () => {
  it('Welcome opens Help inside Studio', () => {
    render(<MemoryRouter><WelcomePage /></MemoryRouter>);
    const to = (name: string) => screen.getByRole('link', { name }).getAttribute('href');
    expect(to('View Documentation')).toBe('/help');
    expect(to('Getting Started Guide')).toBe('/help/getting-started/quick-tour');
    expect(to('How voice cloning works')).toBe('/help/concepts/voices');
    expect(to('Plugins and engines')).toBe('/help/plugin-sdk/overview');
    expect(to('Read the docs')).toBe('/help');
    for (const link of screen.getAllByRole('link')) expect(link).not.toHaveAttribute('target');
  });

  it('Outside apps opens the developer guide inside Studio', () => {
    render(<MemoryRouter><IntegrationsPage /></MemoryRouter>);
    const guide = screen.getByRole('link', { name: /Developer guide/ });
    expect(guide).toHaveAttribute('href', '/help/api/overview');
    expect(guide).not.toHaveAttribute('target');
  });
});
