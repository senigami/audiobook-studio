/**
 * CreditsCard.test.tsx
 *
 * Settings > About Credits card: copy, links and the Copy Credit button.
 * Mocks: navigator.clipboard (browser boundary) and timers.
 * Does NOT mock CreditsCard or ExternalLink. The credit and URL strings are
 * written out in full here on purpose; do not import them from the component.
 */
import { readFileSync } from 'node:fs';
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

  it('states the voice terms plainly: non-commercial, credit required, commercial by contacting the publisher', () => {
    renderCard();
    expect(screen.getByText(/free for non-commercial use if you credit it/)).toBeInTheDocument();
    expect(screen.getByText(/For commercial use, contact Bright Oddity Press\./)).toBeInTheDocument();
    expect(screen.queryByText(/commercial ones included/i)).not.toBeInTheDocument();
  });

  it('links to the publisher, the Apache license, the commercial contact and the voice licence', () => {
    renderCard();
    expect(screen.getByRole('link', { name: /^Bright Oddity Press/ })).toHaveAttribute(
      'href',
      'https://brightodditypress.com/',
    );
    expect(screen.getByRole('link', { name: /^View License/ })).toHaveAttribute(
      'href',
      'https://www.apache.org/licenses/LICENSE-2.0',
    );
    expect(screen.getByRole('link', { name: /^Contact Bright Oddity Press/ })).toHaveAttribute(
      'href',
      'https://brightodditypress.com/contact',
    );
    expect(screen.getByRole('link', { name: /^View Studio Voice Licence/ })).toHaveAttribute(
      'href',
      'https://github.com/senigami/audiobook-studio/blob/main/licenses/STUDIO-VOICE-LICENSE.md',
    );
  });

  it('shows the publisher logo as one link, with the plain-text website link gone', () => {
    const { container } = renderCard();
    const logo = screen.getByRole('link', { name: 'Bright Oddity Press' });
    expect(logo).toHaveAttribute('href', 'https://brightodditypress.com/');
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
    expect(container.querySelectorAll('a[href="https://brightodditypress.com/"]')).toHaveLength(1);
    expect(screen.getByRole('link', { name: /^Contact Bright Oddity Press/ })).toBeInTheDocument();
  });

  it('ends with the maker credit and the logo, after the licence and the voice section', () => {
    const { container } = renderCard();
    const follows = (a: Node, b: Node) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    const voiceLicence = screen.getByRole('link', { name: /^View Studio Voice Licence/ });
    const apache = screen.getByRole('link', { name: /^View License/ });
    const maker = screen.getByText('Made by Steven L. Dunn, from Bright Oddity Press.');
    const logo = screen.getByRole('link', { name: 'Bright Oddity Press' });
    expect(follows(apache, maker)).toBe(true);
    expect(follows(voiceLicence, maker)).toBe(true);
    expect(follows(maker, logo)).toBe(true);
    const card = container.querySelector('section.credits-card') as HTMLElement;
    expect(card.lastElementChild?.contains(logo)).toBe(true);
    expect(card.lastElementChild?.contains(maker)).toBe(true);
  });

  it('inverts the black-ink logo in the dark theme', () => {
    const css = readFileSync('src/pages/Settings/components/CreditsCard.css', 'utf8');
    expect(css).toMatch(/\[data-theme="dark"\][^{]*credits-card__logo[^{]*\{[^}]*filter:\s*invert\(1\)/);
  });

  it('opens every external link in a new tab with noopener and noreferrer', () => {
    const { container } = renderCard();
    const external = container.querySelectorAll('a[target="_blank"]');
    expect(external).toHaveLength(4);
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
