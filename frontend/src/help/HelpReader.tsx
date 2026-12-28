/**
 * The topic list and the open topic. No router inside, so the app and the
 * public handbook page show the same thing.
 */
import React, { useEffect, useRef, useState } from 'react';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { HelpLink } from './HelpLink';
import { HelpSearch } from './HelpSearch';
import { InlineMarkdown, Markdown } from './markdown';
import { firstTopic, topics } from './pages';
import { toc } from './toc';
import './help.css';

export interface HelpReaderProps {
  /** "section/name", or null for the first topic. */
  page: string | null;
  onOpen: (page: string) => void;
  /** The address of a topic. */
  hrefFor: (page: string) => string;
  /** Without it there is no "Open this screen" button. */
  onOpenScreen?: (path: string) => void;
}

export const HelpReader: React.FC<HelpReaderProps> = ({ page, onOpen, hrefFor, onOpenScreen }) => {
  const id = page ?? firstTopic;
  const topic = topics.get(id);
  const narrow = useMediaQuery('(max-width: 860px)');
  const [listOpen, setListOpen] = useState(false);
  const top = useRef<HTMLDivElement>(null);
  const shown = useRef(id);
  const heading = useRef<HTMLHeadingElement>(null);
  const focusHeading = useRef(false);

  const name = topic?.title ?? "That topic isn't here";
  useEffect(() => {
    const before = document.title;
    document.title = `${name} | Audiobook Studio Help`;
    return () => { document.title = before; };
  }, [name]);

  useEffect(() => {
    if (shown.current === id) return;
    shown.current = id;
    setListOpen(false);
    top.current?.scrollIntoView?.({ block: 'start' });
    if (focusHeading.current) heading.current?.focus({ preventScroll: true });
    focusHeading.current = false;
  }, [id]);

  const open = (next: string, moveFocus: boolean) => {
    setListOpen(false);
    if (moveFocus && next === id) heading.current?.focus();
    else focusHeading.current = moveFocus;
    onOpen(next);
  };
  // The narrow list closes around the row or field that had the focus.
  const fromList = { href: hrefFor, open: (next: string) => open(next, narrow) };
  // A link in the text goes away with its topic.
  const fromText = { href: hrefFor, open: (next: string) => open(next, true) };

  const rows = (pages: string[]) => (
    <ul>
      {pages.map(pageId => (
        <li key={pageId}>
          <HelpLink className="help-row" page={pageId} links={fromList} aria-current={pageId === id ? 'page' : undefined}>
            {topics.get(pageId)!.title}
          </HelpLink>
        </li>
      ))}
    </ul>
  );

  const list = (
    <HelpSearch onOpen={fromList.open}>
      {toc.map(group => (group.closed ? (
        <details key={group.title} className="help-group" open={group.pages.includes(id) || undefined}>
          <summary><h2>{group.title}</h2></summary>
          {rows(group.pages)}
        </details>
      ) : (
        <div key={group.title} className="help-group">
          <h2>{group.title}</h2>
          {rows(group.pages)}
        </div>
      )))}
    </HelpSearch>
  );

  return (
    <div className="help" ref={top}>
      <nav className="help-list" aria-label="Help topics">
        {narrow ? (
          <details open={listOpen} onToggle={event => setListOpen(event.currentTarget.open)}>
            <summary className="help-row help-list__toggle">Topics</summary>
            {list}
          </details>
        ) : list}
      </nav>
      <article className="help-topic" key={id}>
        {topic ? (
          <>
            <div className="help-topic__top">
              <span>{topic.group}</span>
              {topic.screen && onOpenScreen && (
                <button type="button" className="btn-ghost help-open" onClick={() => onOpenScreen(topic.screen!)}>
                  Open this screen
                </button>
              )}
            </div>
            <h1 ref={heading} tabIndex={-1}>{topic.title}</h1>
            <p className="help-summary"><InlineMarkdown nodes={topic.summary} links={fromText} /></p>
            <Markdown blocks={topic.blocks} links={fromText} />
          </>
        ) : (
          <>
            <h1 ref={heading} tabIndex={-1}>That topic isn't here</h1>
            <p>Pick another from the list, or search for it.</p>
          </>
        )}
      </article>
    </div>
  );
};
