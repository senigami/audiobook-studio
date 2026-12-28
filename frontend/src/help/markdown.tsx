import React from 'react';
import { SceneFigure } from './SceneFigure';
import { CALLOUT_LABELS, type Block, type Inline } from './parseMarkdown';

export const InlineMarkdown: React.FC<{ nodes: Inline[]; onOpen: (page: string) => void }> = ({ nodes, onOpen }) => (
  <>
    {nodes.map((node, i) => {
      if (typeof node === 'string') return <React.Fragment key={i}>{node}</React.Fragment>;
      if (node.type === 'code') return <code key={i}>{node.text}</code>;
      const children = <InlineMarkdown nodes={node.children} onOpen={onOpen} />;
      if (node.type === 'strong') return <strong key={i}>{children}</strong>;
      if (node.type === 'em') return <em key={i}>{children}</em>;
      if (node.href.startsWith('https://')) {
        return <a key={i} href={node.href} target="_blank" rel="noopener noreferrer">{children}</a>;
      }
      return (
        <a key={i} href={`#${node.href}`} onClick={event => { event.preventDefault(); onOpen(node.href); }}>
          {children}
        </a>
      );
    })}
  </>
);

export const Markdown: React.FC<{ blocks: Block[]; onOpen: (page: string) => void }> = ({ blocks, onOpen }) => {
  const text = (nodes: Inline[]) => <InlineMarkdown nodes={nodes} onOpen={onOpen} />;
  return (
    <>
      {blocks.map((block, i) => {
        switch (block.type) {
          case 'heading':
            return block.level === 2 ? <h2 key={i}>{text(block.children)}</h2> : <h3 key={i}>{text(block.children)}</h3>;
          case 'paragraph':
            return <p key={i}>{text(block.children)}</p>;
          case 'list': {
            const List = block.ordered ? 'ol' : 'ul';
            return <List key={i}>{block.items.map((item, n) => <li key={n}>{text(item)}</li>)}</List>;
          }
          // Wide code and tables scroll, so the keyboard has to be able to reach them.
          case 'code':
            return <pre key={i} tabIndex={0}><code>{block.text}</code></pre>;
          case 'table':
            return (
              <div key={i} className="help-table" tabIndex={0}>
                <table>
                  <thead><tr>{block.head.map((cell, n) => <th key={n} scope="col">{text(cell)}</th>)}</tr></thead>
                  <tbody>
                    {block.rows.map((row, r) => <tr key={r}>{row.map((cell, n) => <td key={n}>{text(cell)}</td>)}</tr>)}
                  </tbody>
                </table>
              </div>
            );
          case 'callout':
            return (
              <div key={i} className={`help-callout help-callout--${block.kind}`}>
                <p className="help-callout__label">{CALLOUT_LABELS[block.kind]}</p>
                <Markdown blocks={block.blocks} onOpen={onOpen} />
              </div>
            );
          case 'scene':
            return <SceneFigure key={block.id} id={block.id} title={block.title} />;
        }
      })}
    </>
  );
};
