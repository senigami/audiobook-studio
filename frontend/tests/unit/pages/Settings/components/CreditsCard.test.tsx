/**
 * CreditsCard.test.tsx
 *
 * Settings > About Credits card: copy, links and the Copy Credit button.
 * Mocks: navigator.clipboard (browser boundary) and timers.
 * Does NOT mock CreditsCard or ExternalLink. The credit and URL strings are
 * written out in full here on purpose; do not import them from the component.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CreditsCard } from '@/pages/Settings/components/CreditsCard';

const CREDIT = 'AI voice: Studio Narrator, created from the voice of Steven L. Dunn';

function setClipboard(writeText: ((text: string) => Promise<void>) | undefined) {
  Object.defineProperty(navigator, 'clipboard', {
    value: writeText ? { writeText } : undefined,
    configurable: true,
  });
}

const renderCard = () =>
  render(
    <MemoryRouter>
      <CreditsCard />
    </MemoryRouter>,
  );

describe('CreditsCard', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    setClipboard(undefined);
  });

  it('shows the heading, the publisher line and the exact credit as selectable text', () => {
    renderCard();
    expect(screen.getByRole('heading', { name: 'Credits' })).toBeInTheDocument();
    expect(screen.getByText('Made by Steven L. Dunn, from Bright Oddity Press.')).toBeInTheDocument();
    expect(screen.getByText(CREDIT)).toBeInTheDocument();
  });

  it('says the voice is free to use and that credit is optional', () => {
    renderCard();
    expect(screen.getByText(/voice is free to use\. You don't have to credit it/)).toBeInTheDocument();
    expect(screen.queryByText(/if you credit it/)).not.toBeInTheDocument();
  });

  it('links to the publisher, the Apache license and the contact page, not a voice licence that does not apply', () => {
    renderCard();
    expect(screen.getByRole('link', { name: /^Bright Oddity Press/ })).toHaveAttribute(
      'href',
      'https://brightodditypress.com/audiobook-studio/',
    );
    expect(screen.getByRole('link', { name: /^View License/ })).toHaveAttribute(
      'href',
      'https://www.apache.org/licenses/LICENSE-2.0',
    );
    expect(screen.getByRole('link', { name: /^Contact Bright Oddity Press/ })).toHaveAttribute(
      'href',
      'https://brightodditypress.com/contact',
    );
    expect(screen.queryByRole('link', { name: /Voice Licence/ })).not.toBeInTheDocument();
  });

  it('shows the publisher logo as one link, with the plain-text website link gone', () => {
    const { container } = renderCard();
    const logo = screen.getByRole('link', { name: 'Bright Oddity Press' });
    expect(logo).toHaveAttribute('href', 'https://brightodditypress.com/audiobook-studio/');
    const images = logo.querySelectorAll('img');
    expect(images).toHaveLength(2);
    images.forEach((img) => {
      expect(img).toHaveAttribute('alt', '');
      expect(img).toHaveAttribute('width');
      expect(img).toHaveAttribute('height');
    });
    expect(images[0].getAttribute('src')).toMatch(/brand\/bright-oddity-press-mark\.png$/);
    expect(images[1].getAttribute('src')).toMatch(/brand\/bright-oddity-press-wordmark\.png$/);
    expect(screen.queryByRole('link', { name: /^brightodditypress\.com/ })).not.toBeInTheDocument();
    expect(container.querySelectorAll('a[href="https://brightodditypress.com/audiobook-studio/"]')).toHaveLength(1);
    expect(screen.getByRole('link', { name: /^Contact Bright Oddity Press/ })).toBeInTheDocument();
  });

  it('opens every external link in a new tab with noopener and noreferrer', () => {
    const { container } = renderCard();
    const external = container.querySelectorAll('a[target="_blank"]');
    expect(external).toHaveLength(3);
    external.forEach((a) => {
      const rel = (a.getAttribute('rel') ?? '').split(/\s+/);
      expect(rel).toContain('noopener');
      expect(rel).toContain('noreferrer');
    });
  });

  it('links to the Engines page in the same tab', () => {
    renderCard();
    const link = screen.getByRole('link', { name: 'Open Engines' });
    expect(link).toHaveAttribute('href', '/engines');
    expect(link).not.toHaveAttribute('target');
  });

  it('copies the credit, says so, and reverts after two seconds', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    setClipboard(writeText);
    renderCard();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Copy Credit' }));
    });

    expect(writeText).toHaveBeenCalledWith(CREDIT);
    expect(screen.getByRole('button', { name: 'Copied!' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Credit copied.');

    act(() => {
      vi.advanceTimersByTime(2000);
    });

    expect(screen.getByRole('button', { name: 'Copy Credit' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('tells the user how to recover when the clipboard write is rejected', async () => {
    setClipboard(vi.fn().mockRejectedValue(new Error('denied')));
    renderCard();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Copy Credit' }));
    });

    expect(screen.getByRole('alert')).toHaveTextContent("Couldn't copy. Select the credit and copy it yourself.");
    expect(screen.getByText(CREDIT)).toBeInTheDocument();
  });

  it('tells the user how to recover when the clipboard API is not available', async () => {
    setClipboard(undefined);
    renderCard();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Copy Credit' }));
    });

    expect(screen.getByRole('alert')).toHaveTextContent("Couldn't copy. Select the credit and copy it yourself.");
  });
});
