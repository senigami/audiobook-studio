/**
 * The small Markdown subset Help pages are written in. Anything outside it
 * throws, naming the file and line, so a page never shows stray markup.
 */
export type Inline =
  | string
  | { type: 'strong'; children: Inline[] }
  | { type: 'em'; children: Inline[] }
  | { type: 'code'; text: string }
  | { type: 'link'; href: string; children: Inline[] };

export type CalloutKind = 'glance' | 'tip' | 'note' | 'warning';

export type Block =
  | { type: 'heading'; level: 2 | 3; children: Inline[] }
  | { type: 'paragraph'; children: Inline[] }
  | { type: 'list'; ordered: boolean; items: Inline[][] }
  | { type: 'code'; text: string }
  | { type: 'table'; head: Inline[][]; rows: Inline[][][] }
  | { type: 'callout'; kind: CalloutKind; blocks: Block[] }
  | { type: 'scene'; id: string; title: string };

export interface ParsedPage {
  title: string;
  summary: Inline[];
  screen: string | null;
  blocks: Block[];
}

export const CALLOUT_LABELS: Record<CalloutKind, string> = {
  glance: 'At a glance',
  tip: 'Tip',
  note: 'Note',
  warning: 'Heads up',
};

type Fail = (message: string) => never;

const ALNUM = /[A-Za-z0-9]/;
const HREF = /^(https:\/\/[^\s()]+|[a-z0-9-]+\/[a-z0-9-]+)$/;

export const parseInline = (source: string, fail: Fail): Inline[] => {
  let at = 0;

  const run = (end: '**' | '*' | ']' | null): Inline[] => {
    const out: Inline[] = [];
    let text = '';
    const flush = () => {
      if (text) out.push(text);
      text = '';
    };
    while (at < source.length) {
      const char = source[at];
      const next = source[at + 1] ?? '';
      if (char === '\\' && next && !ALNUM.test(next) && next !== ' ') {
        text += next;
        at += 2;
      } else if (end && source.startsWith(end, at)
        // Inside *em*, ** opens bold, but *** closes the em first.
        && !(end === '*' && next === '*' && source[at + 2] !== '*')) {
        at += end.length;
        flush();
        if (!out.length) fail('empty emphasis or link');
        return out;
      } else if (char === '`') {
        const close = source.indexOf('`', at + 1);
        if (close < 0) fail('unclosed `');
        flush();
        out.push({ type: 'code', text: source.slice(at + 1, close) });
        at = close + 1;
      } else if (char === '*') {
        const mark = next === '*' ? '**' : '*';
        at += mark.length;
        if (!source[at] || source[at] === ' ') fail(`a lone ${mark} needs a backslash`);
        flush();
        const children = run(mark);
        out.push(mark === '**' ? { type: 'strong', children } : { type: 'em', children });
      } else if (char === '[') {
        at += 1;
        flush();
        const children = run(']');
        const target = /^\(([^)]*)\)/.exec(source.slice(at));
        if (!target) fail('[text] without (address)');
        if (!HREF.test(target[1])) fail(`link address "${target[1]}" is neither section/page nor https`);
        at += target[0].length;
        out.push({ type: 'link', href: target[1], children });
      } else {
        const prev = source[at - 1] ?? '';
        if (char === '<' && /[A-Za-z/!]/.test(next)) fail('raw HTML is not allowed');
        if (char === '!' && next === '[') fail('an image must be a scene on its own line');
        if (char === '~' && next === '~') fail('strikethrough is not supported');
        if (char === '_' && (ALNUM.test(prev) !== ALNUM.test(next)) && prev !== '_' && next !== '_') {
          fail('use * for emphasis, or \\_ for an underscore');
        }
        text += char;
        at += 1;
      }
    }
    if (end) fail(`unclosed ${end === ']' ? '[' : end}`);
    flush();
    return out;
  };

  return run(null);
};

/** Cells of a table row; a | inside code or after a backslash is text. */
const cells = (line: string, fail: Fail): string[] => {
  if (!line.endsWith('|')) fail('a table row must end with |');
  const out: string[] = [];
  let cell = '';
  let code = false;
  for (let i = 1; i < line.length; i++) {
    const char = line[i];
    if (char === '\\' && !code) {
      cell += char + (line[++i] ?? '');
      continue;
    }
    if (char === '`') code = !code;
    if (char === '|' && !code) {
      out.push(cell.trim());
      cell = '';
    } else cell += char;
  }
  return out;
};

const SCENE = /^!\[([^\]]+)\]\(scene:([a-z0-9-]+)\)$/;
const CALLOUT = /^> (At a glance|Tip|Note|Heads up)$/;
const BULLET = /^- /;
const NUMBER = /^\d+\. /;
const STARTS_BLOCK = /^(```|#|>|!\[|\||- |\d+\. )/;

const parseBlocks = (lines: string[], first: number, file: string, inCallout: boolean): Block[] => {
  const blocks: Block[] = [];
  let at = 0;
  const failAt = (index: number): Fail => message => {
    throw new Error(`${file}:${first + index}: ${message}`);
  };
  const inline = (text: string, index: number) => parseInline(text, failAt(index));
  const unsupported = (line: string, index: number) => {
    if (/^\s/.test(line)) failAt(index)('indented and nested blocks are not supported');
    if (/^([*+] |-{3,}|={3,}|\*{3,}|_{3,})/.test(line)) failAt(index)('unsupported list marker or rule');
  };

  while (at < lines.length) {
    const line = lines[at];
    const fail: Fail = failAt(at);
    if (!line.trim()) {
      at += 1;
      continue;
    }
    unsupported(line, at);
    if (inCallout && /^(```|#|>|!\[|\|)/.test(line)) fail('a callout holds only paragraphs and lists');

    if (line.startsWith('```')) {
      const close = lines.indexOf('```', at + 1);
      if (close < 0) fail('unclosed code fence');
      blocks.push({ type: 'code', text: lines.slice(at + 1, close).join('\n') });
      at = close + 1;
    } else if (line.startsWith('#')) {
      const heading = /^(#{2,3}) (.+)$/.exec(line);
      if (!heading) fail('only ## and ### headings are supported');
      blocks.push({ type: 'heading', level: heading[1].length as 2 | 3, children: inline(heading[2], at) });
      at += 1;
    } else if (line.startsWith('![')) {
      const scene = SCENE.exec(line);
      if (!scene) fail('an image must be ![title](scene:id)');
      blocks.push({ type: 'scene', title: scene[1], id: scene[2] });
      at += 1;
    } else if (line.startsWith('>')) {
      const label = CALLOUT.exec(line)?.[1];
      if (!label) fail('a quote must start with At a glance, Tip, Note or Heads up');
      let end = at + 1;
      while (lines[end]?.startsWith('>')) end += 1;
      const inner = lines.slice(at + 1, end).map(text => text.replace(/^> ?/, ''));
      const kind = (Object.keys(CALLOUT_LABELS) as CalloutKind[]).find(key => CALLOUT_LABELS[key] === label)!;
      blocks.push({ type: 'callout', kind, blocks: parseBlocks(inner, first + at + 1, file, true) });
      at = end;
    } else if (BULLET.test(line) || NUMBER.test(line)) {
      const ordered = NUMBER.test(line);
      const marker = ordered ? NUMBER : BULLET;
      const items: Inline[][] = [];
      while (marker.test(lines[at] ?? '')) {
        items.push(inline(lines[at].replace(marker, ''), at));
        at += 1;
      }
      blocks.push({ type: 'list', ordered, items });
    } else if (line.startsWith('|')) {
      const head = cells(line, fail);
      if (!/^\|( ?:?-+:? ?\|)+$/.test(lines[at + 1] ?? '')) failAt(at + 1)('a table needs a |---| line');
      const row = (text: string, index: number) => cells(text, failAt(index)).map(cell => inline(cell, index));
      const rows: Inline[][][] = [];
      const headCells = head.map(cell => inline(cell, at));
      at += 2;
      while (lines[at]?.startsWith('|')) {
        rows.push(row(lines[at], at));
        if (rows[rows.length - 1].length !== head.length) failAt(at)('this row has a different number of cells');
        at += 1;
      }
      blocks.push({ type: 'table', head: headCells, rows });
    } else {
      const start = at;
      const text = [line];
      at += 1;
      while (lines[at]?.trim() && !STARTS_BLOCK.test(lines[at])) {
        unsupported(lines[at], at);
        text.push(lines[at]);
        at += 1;
      }
      blocks.push({ type: 'paragraph', children: inline(text.join(' '), start) });
    }
  }
  return blocks;
};

export const parsePage = (source: string, file: string): ParsedPage => {
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  const fail = (index: number, message: string): never => {
    throw new Error(`${file}:${index + 1}: ${message}`);
  };
  if (lines[0] !== '---') fail(0, 'a page starts with front matter');
  const end = lines.indexOf('---', 1);
  if (end < 0) fail(0, 'unclosed front matter');
  const meta = new Map<string, { value: string; index: number }>();
  for (let i = 1; i < end; i++) {
    const field = /^(title|summary|screen): (.+)$/.exec(lines[i]);
    if (!field) fail(i, 'front matter holds only title, summary and screen');
    else meta.set(field[1], { value: field[2], index: i });
  }
  const title = meta.get('title');
  const summary = meta.get('summary');
  if (!title || !summary) return fail(0, 'title and summary are required');
  return {
    title: title.value,
    summary: parseInline(summary.value, message => fail(summary.index, message)),
    screen: meta.get('screen')?.value ?? null,
    blocks: parseBlocks(lines.slice(end + 1), end + 2, file, false),
  };
};

export const inlineText = (nodes: Inline[]): string => nodes
  .map(node => (typeof node === 'string' ? node : node.type === 'code' ? node.text : inlineText(node.children)))
  .join('');

/** The words a reader sees, one entry per line, cell or item. */
export const blockText = (blocks: Block[]): string[] => blocks.flatMap(block => {
  switch (block.type) {
    case 'heading':
    case 'paragraph': return [inlineText(block.children)];
    case 'list': return block.items.map(inlineText);
    case 'code': return [block.text];
    case 'table': return [block.head, ...block.rows].flat().map(inlineText);
    case 'callout': return [CALLOUT_LABELS[block.kind], ...blockText(block.blocks)];
    case 'scene': return [];
  }
});
