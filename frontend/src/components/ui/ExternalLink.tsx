import React from 'react';
import { ExternalLink as ExternalLinkIcon } from 'lucide-react';

interface ExternalLinkProps {
  href: string;
  children: React.ReactNode;
  className?: string;
}

/**
 * Canonical external link: a real anchor that opens a new tab without leaking
 * the opener or the referrer (the app runs on 127.0.0.1 or a LAN address that
 * should not be sent to a third-party site).
 */
export const ExternalLink: React.FC<ExternalLinkProps> = ({ href, children, className }) => (
  <a
    href={href}
    target="_blank"
    rel="noopener noreferrer"
    className={className ? `external-link ${className}` : 'external-link'}
  >
    {children}
    <ExternalLinkIcon size={12} aria-hidden="true" className="external-link__icon" />
    {' '}
    <span className="sr-only">(opens in a new tab)</span>
  </a>
);
