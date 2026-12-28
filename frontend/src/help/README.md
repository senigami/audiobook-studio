# Help pages

One set of pages, two readers: Help inside Studio (`/help`) and the public handbook
(`docs/demo/#/handbook`). Both are `HelpReader`.

## Add or edit a page

1. Write `pages/<section>/<name>.md`.
2. Add `<section>/<name>` to `toc.ts`, in the group and place it belongs.
3. Run `npx vitest run tests/unit/help --maxWorkers=1`.
4. Rebuild the public site: `npm run build:demo`.

A page starts with front matter:

```
---
title: Voice Lab
summary: One or two sentences: what this is, or what you will do.
screen: /voices
---
```

`screen` is optional and draws "Open this screen". It is an app path, or `book`,
`book/<tab>` or `chapter` for the most recently opened book.

The Markdown is a small subset: `##` and `###`, paragraphs, `-` and `1.` lists (no
nesting), `**bold**`, `*italic*`, `` `code` ``, fenced code, pipe tables,
`[text](section/name)` or `[text](https://...)`, and quotes that start with
`> At a glance`, `> Tip`, `> Note` or `> Heads up`. A backslash keeps a mark as text.
Anything else fails the unit test, naming the file and line.

## Show a scene

Put `![Title of the scene](scene:<id>)` on its own line, near the text about that task.
Scenes live in `src/demo/scenes/`; a new one is added to `library.ts` there, then the
public site is rebuilt so the page has something to play.

## Writing

- Plain words, short sentences, second person, present tense. "Press **New book**, then...".
- Use the words on screen.
- Open with a summary, then "At a glance" with two to four points.
- How-to pages are numbered steps and what to do if it goes wrong. Reference pages are a
  table. Concept pages say what it is, why it matters, and how it works.
- Pages for general users explain terms. API and plugin pages give exact routes, shapes
  and a worked example that can be pasted to an assistant.
- Link to a concept instead of explaining it again.
- Describe what is built today, not plans.
