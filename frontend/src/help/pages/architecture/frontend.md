---
title: Frontend Architecture
summary: The UI is a React app that keeps server data and live overlays apart.
---

> At a glance
> - pages, components, hooks, store, theme.
> - Server data versus live overlays.
> - Tests under `frontend/tests`.

## Layout

**The app is organized into pages, components, hooks, a store and theme.** The store holds UI state; it isn't a second copy of the server's data.

## Server data and overlays

**Lasting data comes from the backend; live overlays show work in flight.** Keeping them apart stops the UI drifting from the server. Editor drafts never blindly overwrite the server's copy.
