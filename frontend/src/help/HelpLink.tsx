import React from 'react';

export interface HelpLinks {
  /** The topic's own address, for a new tab or a copied link. */
  href: (page: string) => string;
  open: (page: string) => void;
}

export const HelpLink: React.FC<{ page: string; links: HelpLinks } & React.AnchorHTMLAttributes<HTMLAnchorElement>> = ({
  page, links, children, ...rest
}) => (
  <a {...rest} href={links.href(page)} onClick={event => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    links.open(page);
  }}>
    {children}
  </a>
);
