---
title: Studio Dev Mode Preview
summary: A plugin can show a dev panel on its engine card, so you can see and drive it inside Studio while you build it.
---

> At a glance
> - Turn it on in the plugin's manifest.
> - Its engine card gains a dev panel.
> - Run the plugin's scenario fixtures.

## Turning it on

**Put `"dev": {"enabled": true}` in the plugin's `manifest.json`** and refresh the Engines page. Turn it off before you share the plugin.

Developer mode in Settings > General is separate: it shows the Developer tab and debug copy buttons.

## The dev panel

**On the Engines page, an engine card shows a dev console** that lists the plugin's scenarios and runs them, so you can check behavior without a full render.
