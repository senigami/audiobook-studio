# Live Demos

Want to poke around before installing anything? The interactive demo is Studio itself running in your browser on a small sample library. No server and no install, and nothing you do is saved.

## What the demo shows

The real screens: Library, a book's Contents, Cast and Publish, the chapter editor, Voices, Queue, Engines and Settings. You can cast lines, render a chapter and pause the queue. Anything it cannot pretend to do says it is switched off.

Fourteen short scenes play common tasks by themselves. Add `#/scene/cast-chapter` (or `render-chapter`, `add-book` and so on) to the demo address.

## Links

| What | URL |
|------|-----|
| Interactive demo | https://senigami.github.io/audiobook-studio/demo/ |
| One scene | https://senigami.github.io/audiobook-studio/demo/#/scene/cast-chapter |

Add `?embed=1` to hide the demo header.

## For developers

The demo is its own Vite build (`frontend/vite.demo.config.ts`). It writes to `docs/demo/` and is served from `/audiobook-studio/demo/` on GitHub Pages. To rebuild it:

```bash
npm -C frontend run build:demo
```

That builds what the public site serves. `build:demo:full` adds internal testing screens and is never published.

---

[[Home]] | [[Getting Started]]
