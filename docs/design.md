# Palette conversion and upstream inventory

The build tokenizes the **pinned local source** in `src/themes/blueprint.css`,
then appends `src/palette.css`, and inlines the finished stylesheet into
`extension.js`. The upstream CSS is kept byte-for-byte as the reviewable
original/fallback inventory. Roam does not receive the converter, parse page
CSS, or rewrite colors with runtime regular expressions, and `extension.js`
injects the stylesheet only while a validated local Omarchy palette is active on
Linux. `src/blueprint.mjs` and `src/upstream.mjs` are build-time modules only.

A changed upstream source hash fails the build and requires a new review.

## Role decisions

| Context | Local role |
| --- | --- |
| Page/root/main article, diagram and graph canvas | Required `background` |
| Body/headings/general text | Required `foreground` |
| Menus, dialogs, sidebars, cards, input/code surfaces | Small foreground/background mixes; not a terminal color guessed to be a web surface |
| Secondary labels, tags, placeholders | 94% foreground + 6% background, rather than the often unreadable terminal `muted`/`dark_foreground` |
| Disabled text | Separate lower-contrast role; active `:not(:disabled)` selectors are not mistaken for disabled states |
| Links and semantic text | Named color with foreground mixed in for readable pale accents on light backgrounds |
| Focus/indicator/border accents | `accent` → `blue` → `foreground` |
| Danger/success/warning and syntax colors | Named red/green/orange/etc. → accent; syntax strings and property names distinguish the same original literal by selector |
| Selected text | Explicit selection background/foreground, or a background/accent mix and foreground |
| Solid intent buttons, selected dates, checked controls, pills | Foreground-tinted accent/status fill with background-colored text; hover and active fills are separate |
| Tooltips, normal Blueprint tags, shortcut badges, slider labels | Foreground surface with background ink; not ordinary text/surface mapping |
| Popover arrows | Match their panel or inverse tooltip surface, with separate border ink |
| Hairline shadow outlines | Palette-derived border |
| Blurred elevation shadows / gradient highlights | Separate palette/opacity roles, with original lengths, stops, and shadow order intact |
| Diagram and graph defaults | Semantic custom properties; no blanket SVG/path/node recoloring |

Optional terminal shades remain valid source fields, but are not automatically
promoted to body text or large panel surfaces. Dark-mode elevation can use
`darker_background`. Available bright red/yellow/green/cyan/blue/magenta fields
feed their dark-mode semantic roles, falling back to their normal names.

Every replaced value retains its exact original literal as a `var()` fallback.
When local palette following is paused, the stylesheet falls back to stock
Blueprint colors.

## Mode authority and content boundaries

All 620 `prefers-color-scheme: dark` blocks are retained and gated with a
zero-specificity `:where(:not(html[data-omarchy-active="true"], ...))` selector
while local following is active. The extension's `bp3-light`/`bp3-dark` classes
select the matching mode branch, and `palette.css` sets `color-scheme` from
`data-omarchy-mode`. Responsive media, layout, fonts, spacing, and declaration
order do not change.

Every original inversion filter resolves to `none` while following so direct
diagram/graph colors are not inverted twice. Authored diagram fills, edge
colors, SVGs, images, Mermaid content, and color-picker swatches are not
rewritten or counter-inverted.

Intentionally preserved color values:

- 16 declarations in authored yellow highlight span rules (fixed contrasting ink).
- 4 white backgrounds for WorkBench embedded HTML documents.
- 232 fully transparent colors in invisible shadows and gradient endpoints.
- 4 Zotero-Roam legacy comma-separated HSL channel tuples (their actual
  color-valued custom properties and Blueprint plugin UI rules are tokenized).
