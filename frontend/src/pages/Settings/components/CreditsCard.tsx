import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ExternalLink } from '@/components/ui/ExternalLink';
import './CreditsCard.css';

// One line, so scripts/check_licence_credit.py (rule R4) can read it.
const CREDIT = 'AI voice: Studio Narrator, created from the voice of Steven L. Dunn';

type CopyState = 'idle' | 'copied' | 'failed';

export const CreditsCard: React.FC = () => {
  const [copyState, setCopyState] = useState<CopyState>('idle');
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const copyCredit = async () => {
    window.clearTimeout(timer.current);
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error('Clipboard API unavailable');
      }
      await navigator.clipboard.writeText(CREDIT);
      setCopyState('copied');
      timer.current = window.setTimeout(() => setCopyState('idle'), 2000);
    } catch {
      setCopyState('failed');
    }
  };

  return (
    <section className="credits-card" aria-labelledby="about-credits-heading">
      <h2 id="about-credits-heading" className="inset-heading credits-card__heading">Credits</h2>
      <div className="credits-card__body">
        <p className="credits-card__row">
          <span>Audiobook Studio is open source under the Apache License 2.0.</span>{' '}
          <ExternalLink href="https://www.apache.org/licenses/LICENSE-2.0">View License</ExternalLink>
        </p>

        <p className="credits-card__row">
          <span>
            Voice engines and their models come with their own licenses. Check an engine's terms before you use its audio commercially.
          </span>{' '}
          <Link to="/engines" className="credits-card__link">Open Engines</Link>
        </p>

        <div className="credits-card__row">
          <p className="credits-card__text">
            The Studio Narrator voice released with Audiobook Studio 2.0 is free for non-commercial use if you credit it. For commercial use, contact Bright Oddity Press.
          </p>
          <p className="credits-card__credit">{CREDIT}</p>
          <div className="credits-card__actions">
            <button type="button" className="btn-ghost credits-card__copy" onClick={copyCredit}>
              {copyState === 'copied' ? 'Copied!' : 'Copy Credit'}
            </button>
            <ExternalLink href="https://brightodditypress.com/contact">Contact Bright Oddity Press</ExternalLink>
            <ExternalLink href="https://github.com/senigami/audiobook-studio/blob/main/licenses/STUDIO-VOICE-LICENSE.md">
              View Studio Voice Licence
            </ExternalLink>
          </div>
          <span className="sr-only" role="status">{copyState === 'copied' ? 'Credit copied.' : ''}</span>
          {copyState === 'failed' && (
            <p className="credits-card__error" role="alert">
              Couldn't copy. Select the credit and copy it yourself.
            </p>
          )}
        </div>
        <footer className="credits-card__colophon">
          <p className="credits-card__row">
            <span>Made by Steven L. Dunn, from Bright Oddity Press.</span>
          </p>

          <a
            href="https://brightodditypress.com/"
            target="_blank"
            rel="noopener noreferrer"
            className="credits-card__logo-link"
            aria-label="Bright Oddity Press"
          >
            <img
              src={`${import.meta.env.BASE_URL}brand/bright-oddity-press-mark.png`}
              alt=""
              width={52}
              height={40}
              className="credits-card__logo"
            />
            <img
              src={`${import.meta.env.BASE_URL}brand/bright-oddity-press-wordmark.png`}
              alt=""
              width={120}
              height={60}
              className="credits-card__logo"
            />
          </a>
        </footer>
      </div>
    </section>
  );
};
