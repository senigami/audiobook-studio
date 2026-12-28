import React, { useId, useState } from 'react';
import { searchTopics } from './search';

interface Props {
  onOpen: (page: string) => void;
  /** The grouped list, shown while the field is empty. */
  children: React.ReactNode;
}

export const HelpSearch: React.FC<Props> = ({ onOpen, children }) => {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const listId = useId();
  const searching = query.trim() !== '';
  const found = searching ? searchTopics(query) : [];
  const optionId = (index: number) => `${listId}-${index}`;

  const open = (page: string) => {
    setQuery('');
    onOpen(page);
  };

  const move = (to: number) => {
    setActive(to);
    document.getElementById(optionId(to))?.scrollIntoView?.({ block: 'nearest' });
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      setQuery('');
    } else if (found.length && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault();
      move((active + (event.key === 'ArrowDown' ? 1 : found.length - 1)) % found.length);
    } else if (found[active] && event.key === 'Enter') {
      event.preventDefault();
      open(found[active].id);
    }
  };

  return (
    <>
      <input
        type="search"
        className="form-input help-search"
        role="combobox"
        aria-label="Search Help"
        placeholder="Search Help"
        aria-expanded={found.length > 0}
        aria-controls={listId}
        aria-activedescendant={found.length ? optionId(active) : undefined}
        aria-autocomplete="list"
        value={query}
        onChange={event => { setQuery(event.target.value); setActive(0); }}
        onKeyDown={onKeyDown}
      />
      <ul id={listId} role="listbox" aria-label="Search results" className="help-results" hidden={!found.length}>
        {found.map((topic, index) => (
          // The keyboard is handled by the field, which keeps the focus.
          <li key={topic.id} id={optionId(index)} role="option" aria-selected={index === active}
            className="help-row help-result" onClick={() => open(topic.id)}>
            <span>{topic.title}</span>
            <span className="help-result__group">{topic.group}</span>
          </li>
        ))}
      </ul>
      {searching && !found.length && <p role="status" className="help-none">No topics match.</p>}
      {!searching && children}
    </>
  );
};
