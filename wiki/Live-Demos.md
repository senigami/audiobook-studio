# Live Demos

Want to poke around before installing anything? The interactive demo is a tour of the real Studio screens, running in your browser. No server, no install, and no way to break it.

## What the tour shows

- Library (open a book to see its Book, Contents, Cast, Lexicon, Publish and Backups tabs)
- Voices
- Activity
- Engines
- Integrations
- Settings

Everything it reads comes from built-in sample data, so it makes no network calls.

## Links

| What | URL |
|------|-----|
| Interactive demo (app tour) | https://senigami.github.io/audiobook-studio/demo/ |
| Straight to the tour | https://senigami.github.io/audiobook-studio/demo/#/stage/site-mockup |

Add `?embed=1` to hide the demo header.

## For developers

The demo is its own Vite build (`frontend/vite.demo.config.ts`). It writes to `docs/demo/` and is served from `/audiobook-studio/demo/` on GitHub Pages. To rebuild it:

```bash
npm -C frontend run build:demo
```

That builds the tour only, which is what the public site serves. `build:demo:full` adds internal testing screens and is never published.

---

[[Home]] | [[Getting Started]]
