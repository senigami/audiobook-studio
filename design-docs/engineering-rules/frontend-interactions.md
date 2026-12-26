# Frontend Interactions

Use this file for styling decisions, component boundaries, semantics, and layout responsiveness.

## Core Rules

- Prefer theme variables over hardcoded colors.
- Preserve focus behavior, keyboard access, and semantics.
- High-level interaction logic should use reliable state and clear component boundaries rather than fragile styling hacks.
- Keep layouts usable on desktop and mobile.
- Sticky controls and two-pane layouts must degrade gracefully on smaller screens.
- Prefer semantic HTML and accessible component patterns before adding ARIA; when ARIA is needed, keep labels and live regions accurate.
- Clean up timers, subscriptions, listeners, observers, and async effects on unmount.
- Use stable, meaningful keys for rendered lists; never rely on labels that can collide when a durable id exists.
- Keep components focused. Extract hooks or child components when a component starts owning unrelated state, effects, or rendering policy.
- Avoid `any` and unnecessary casts in TypeScript. Use explicit prop types, type guards, and discriminated unions where they clarify runtime states.
- Use explicit return types for exported helpers and public hooks when inference does not communicate the contract clearly.
- Memoize only where it protects an expensive calculation, stable callback boundary, or measured render issue; do not add memoization as decoration.
- Loading, error, empty, disabled, and success states should be user-meaningful and testable by role, label, or visible behavior.

## Stable selectors for repeated UI

Tests, Playwright specs and agent browser tools must be able to find and tell apart an element that renders more than once (a card, a row, a list item).

1. **Role and accessible name first.** Give every control a real, unique `aria-label` or visible text and select it with `getByRole(role, { name })`. That is Playwright's recommended path and it is an accessibility fix in its own right. Do not add a `data-testid` where a unique accessible name already does the job.
2. **`data-testid` on the repeated container, keyed by the real entity id.** `` data-testid={`voice-row-${voice.id}`} ``, never the array index (it changes when the list sorts or filters) and never a CSS class. Find the container first, then scope into it with `within(container).getByRole(...)`, so the controls inside can keep short labels. A singleton panel or drawer may use a static testid.
3. **Shared components that act on one entity take a prop that names it** and put it in their own label: `ActionMenu`'s `entityLabel` gives "More actions for <name>". A single page-level menu (a toolbar) may keep the generic label.

`frontend/src/pages/Book/components/ChapterTable.tsx` (`chapter-table-row-${chapter.id}`) is the reference example. Test-side rules live in `design-docs/specs/testing-standards.md` (Frontend selectors).
