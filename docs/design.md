# Design

The extension has two engines. `reconcile()` picks one from the live DOM every
time something relevant changes:

| Engine | When | What it injects |
| --- | --- | --- |
| **Roam Studio** | `<style id="roamstudio-theme">` exists ([rcvd/RoamStudio](https://github.com/rcvd/RoamStudio) is active) | A color-only mirror of Roam Studio's theme, its `#roamstudio-settings` recolored in place, and one rule hiding `.roamstudio-dm-toggle` |
| **Blueprint fallback** | No Roam Studio | The build-time tokenized Blueprint theme + `palette.css` |

In both engines a standalone Blueprint theme (`<style id="blueprint-css">`) is
suppressed while following, whichever loads first. Its `disabled` value from
before the extension first saw it is restored on pause and unload.

Both engines set the same root state while following: `data-omarchy-active`,
`data-omarchy-mode`, `bp3-dark`/`bp3-light`, and the `--omarchy-*` variables. Both
are active only on Linux with a validated palette, and not while paused.

An **engine switch** restores only the outgoing engine's stylesheets: the
fallback `<style>` is removed, or Roam Studio's mirror is removed and its theme
re-enabled and its own settings text put back. The root state, the Blueprint
suppression, both MutationObservers and the bridge `EventSource` stay active.

**Pause and `onunload()`** both restore the page and disconnect the bridge.

- injected `<style>` nodes are removed, and Roam Studio's own settings text is
  put back (unless Roam Studio has written newer text since);
- disabled stylesheets get their original `disabled` value back;
- `<html>` classes, attributes and inline variables return to their values from
  before the extension, or to the latest value someone else set. That includes a
  same-mode choice: Roam Studio's toggle removes both mode classes and adds one
  back, which can end exactly where the extension left it. The `<html>` observer
  records old values, so even that is seen, including when it is still queued at
  unload;
- both MutationObservers are disconnected, the `EventSource` is closed and a
  pending reconnect timer is cancelled.

Roam [runs the same unload hook](https://roamdocs.fyi/developer-documentation/roam-depot-extension-api)
for disable, uninstall, update and reload. Roam removes its command and
settings panel. The extension removes its storage listener, cancels panel
feedback and drops its registration. When several copies are loaded, only
the newest runs. Its predecessor resumes on unload and the last copy removes
the shared registry.

**Clear local data** removes only `roam-omarchy-theme:enabled`,
`roam-omarchy-theme:port` and `roam-omarchy-theme:palette`. The running
copy pauses and passes that pause to any remaining copies. Other Roam tabs
sharing the storage area pause when they receive the removal event. A fresh
load uses defaults. The separate systemd service belongs to the Linux user
and can serve several graphs, so only the terminal uninstaller removes it.

On macOS, Windows, iOS and Android the extension never creates observers, opens
no connection and injects nothing.

## Roam Studio mode

### Goal and constraint

While Roam Studio is active, Omarchy should decide **only colors and light/dark
mode**. Everything else the user chose in Roam Studio must survive untouched:

- the theme's layout (Quattro, Craft, Things, Minimal, Bear, Blueprint, Gruvbox,
  Catppuccin, Everforest, Solarized) and `#roamstudio-fonts`;
- the non-color `--rs-*` tokens in `#roamstudio-settings` (fonts, sizes,
  spacing, underlines, radii, widths, weights);
- enabled `roamstudio-module-*` styles, icon sets and collapsed bullets;
- option classes such as `roamstudio-gruvbox-hard` or
  `roamstudio-minimal-dark-black`.

Overriding root tokens alone cannot do this. Roam Studio themes are compiled
SCSS, and most color declarations are literals (usually inside `light-dark()`),
not `var(--rs-*)` references. A token override would recolor a few percent of the
theme and leave the rest in Roam Studio's palette.

### Runtime mirror (and why this is the one runtime rewrite)

The Blueprint fallback is tokenized at build time against a pinned, hash-checked
source. Roam Studio's stylesheet cannot be: the user picks it at runtime, its
text changes with every theme switch, and Roam Studio updates independently. So
in Roam Studio mode, `src/roamstudio.mjs` works on the live stylesheet text. It
is pure and deterministic (no DOM, no network), and the build inlines it into
`extension.js` as a private namespace.

1. `compileStylesheet()` scans the CSS once (about 30–120 ms per theme).
   It records every color **slot**:
   - hex and `rgb/hsl/oklab/oklch` values;
   - named colors, only where a color can appear: never in font lists, strings,
     comments or `url()`;
   - `light-dark()` branches, each with its own mode;
   - Roam Studio's comma-separated `--*-rgb`/`--*-hsl` channel tuples.

   The scanner is a small tokenizer, not a pattern search. Identifiers, numbers
   and hashes are consumed whole, an unquoted `url()` (with escapes) is one
   opaque token, and commas or color names inside comments never count. A
   custom property's value is a color only when a color property consumes it,
   directly or through other tokens, or when its name says so (`--*-color`,
   `--*-background`, …). So `--rs-font-family: Tan` stays a font.

   It also records the media preludes that test `prefers-color-scheme`, each
   rule's text/background pairs, and the root rules that define tokens.
2. `renderSheets()` renders Roam Studio's theme and settings **together**, in
   document order, because a settings token overrides a theme token and is used
   by theme rules.
   It splices new text **only** into those slots. Selectors, declaration order,
   `!important`, fonts, sizes, spacing, widths, radii, underline styles, weights,
   filters and comments are byte-for-byte identical.
3. **Theme:** the extension inserts the copy right after `#roamstudio-theme` and
   sets the source's `disabled` flag. The cascade position is therefore exactly
   Roam Studio's own. Rewriting a `<style>`'s text creates a fresh, enabled
   sheet, so every reconcile disables the source again.
4. **Settings, in place:** the recolored settings are written into
   `#roamstudio-settings` itself, not into a second sheet. Roam Studio's
   "Theme default" swatch sets that element's `sheet.disabled`, reads computed
   colors and re-enables it. With one sheet, that native toggle just works: it
   reads the (recolored) theme default, and nothing stale stays enabled
   afterwards. The extension remembers Roam Studio's own text and the text node
   it wrote. When Roam Studio writes again, even identical text (which replaces
   the text node), that becomes the new source and is rendered again. Pause,
   unload, an engine switch or a replaced settings node put Roam Studio's latest
   own text back, but never over a newer write by Roam Studio. A settings sheet
   that something else disabled stays disabled across these writes.
5. A `MutationObserver` on `<head>` (`childList`, `subtree`, `characterData`)
   reconciles when a watched element (`#roamstudio-theme`,
   `#roamstudio-settings`, `#blueprint-css`) or one of the extension's own is
   added or removed, when something is inserted between the theme and its
   mirror, or when a watched stylesheet's text changes. Unrelated `<style>`
   churn is ignored, and the records of the extension's own writes are taken and
   discarded at the end of each reconcile. A second observer on `<html>` handles
   option-class and attribute changes, ignoring the extension's own inline
   `style`.
6. Every new stylesheet text or node gets the next value of one monotonic
   revision counter. Renders are keyed by palette (with its mode), both sheets'
   revisions and the root state the token rules depend on, so a replaced node
   never reuses an earlier render. An Omarchy light/dark switch only re-renders.

### Mode authority

The extension owns `bp3-dark`/`bp3-light`, so Roam Studio's
`html:root.bp3-dark { color-scheme: dark !important }` makes every
`light-dark()` resolve to the Omarchy mode. Some Roam Studio rules use bare
`@media (prefers-color-scheme: …)` without a `.bp3-light` guard. In the mirror
those preludes become `all` or `not all` to match the Omarchy mode, or
`(min-width: 0px)`/`(max-width: -1px)` inside compound queries. A dark Omarchy
theme on a light OS (or the reverse) therefore never mixes branches. Roam Studio's
top-bar toggle is hidden while following, because it could not win anyway.

### Color transfer

All math is in OKLab. Each theme has **anchors** for both modes, resolved from its
own root tokens under the current `<html>` option classes and attributes:

- **page background:** `--rs-main-background`;
- **body text:** `body`/`html` `color`, then `--rs-bullet-focused`;
- **accent:** `--rs-accent`.

Settings overrides count too. So Gruvbox *hard* or Minimal *black* anchor on
their own backgrounds.

Root tokens are resolved the way the cascade would resolve them:

- `@layer` order is respected. Unlayered declarations beat layered ones, and the
  order reverses for `!important`.
- Rules under `@supports` count only when `CSS.supports()` confirms them (in
  tests without it, they are skipped).
- Media queries are evaluated three-valued (true, false or unknown) for the
  Omarchy mode, with `not`, `and`, `or` and comma lists. Rules that depend on
  anything else (width, `@container`, `@scope`, `@starting-style`) don't count.

- **Neutrals** (≤ 0.035 chroma off the background→text axis) keep their *tonal
  position* `t` between the theme's background (0) and text (1). They are placed
  at the same `t` between the Omarchy `background` and `foreground`. The page
  background and body text therefore become the exact Omarchy colors. Surfaces
  beyond the background extrapolate; colors beyond the text clamp to it.
- **Chromatic colors** take the Omarchy color of their hue family. The families
  are red, orange, yellow, green, cyan, blue and magenta; dark palettes prefer
  the `bright_*` variants, mirroring `palette.css`. A color within 35° of the
  theme accent's hue takes the Omarchy `accent`. Tone is kept relative to the
  theme accent, and saturation relative to the accent's (capped at 1.25×). The
  theme accent itself becomes exactly the Omarchy accent.
- **Inverse islands:** a `light-dark()` branch or a `.bp3-light`/`.bp3-dark`
  rule for the *other* mode maps onto the swapped Omarchy background and
  foreground.
- **`::selection`** uses `selection_background`/`selection_foreground`.
- **Inversion filters** (dark-mode diagrams) are left as Roam Studio wrote them.

### Contrast guards

The transfer never lets guarded text get weaker than the smallest of three
limits: WCAG AA 4.5:1, Roam Studio's own contrast for that text, and the Omarchy
theme's own foreground/background contrast.

- **Pairs** are rules that set both a text color and a fill (`color` with
  `background` or `background-color`). Each side is resolved to its winning
  value across the theme **and** Roam Studio's settings, through `var()` chains
  and `light-dark()`. That covers custom tag and date colors
  (`--rs-tag-color`/`--rs-tag-background`, `--rs-date-color`/
  `--rs-date-background`). The pair is checked in each mode it is painted in, as
  a pair. It is fixed without touching anything else that shares a token:
  - If the text token is used only as this kind of text, it is strengthened on
    its own side, then flipped to the opposite ink (keeping an exact Omarchy
    fill). As a last resort a translucent fill moves away from the text and
    deepens, then the text's alpha rises.
  - If only the fill token is dedicated, the fill moves first.
  - Otherwise the rule's own value becomes `light-dark(light, dark)` with the
    fixed color for the affected mode. Shared tokens keep their values.
- **Page text:** `color` values, text-like `--rs-*` tokens and every token they
  reference through `var()` chains are guarded against the page background.
  Text-like tokens are links, tags, dates, headings, muted and done text.
  `--rs-accent` and the bullet tokens are UI marks with a 3:1 target.

Not guarded, by design:

- A pair whose color comes through a token the theme also declares on non-root
  elements, or only under conditions this module cannot evaluate. Minimal and
  Bear, for example, redeclare their whole palette inverted inside alias
  tooltips, which can contain ordinary page refs and tags. No single fixed value
  is right in both places, so the pair is left as transferred rather than
  frozen.
- Values computed with `calc()` inside a color function are left as written, and
  so is `rgba(var(--channels), a)` at the use site. Its channel token (Roam
  Studio's `--*-rgb` tuples) is transferred.
- Pairs where either side cannot be resolved to one color.

### Verification

On December 19, 2026, all 13 default stylesheets in Roam Studio's
[published revision](https://github.com/rcvd/RoamStudio/commit/b537e792926e21f265954f139bdf0a69b14132c8)
were checked against 24 Omarchy palettes (19 dark, 5 light). Each stylesheet
was compiled, recolored, and parsed again to resolve the page background and
text colors for the selected mode. Both matched the palette in all 312 cases.
This check used the default options and did not measure rendered pixels.

#### Earlier contrast and browser checks

`src/roamstudio.mjs` was checked against Roam Studio commit
[`c239da7`](https://github.com/rcvd/RoamStudio/commit/c239da732003788cc60f939a7352d405991bc372):
all 10 themes × 24 Omarchy palettes (19 dark, 5 light). Compiling a theme takes
about 30–120 ms, and rendering takes under 40 ms.

- **Structure:** in every output, all text outside color slots and
  media preludes is identical to the source.
- **Contrast:** 0 of 96,040 resolvable text/fill pair checks and 0 of 243,484
  text-vs-page slots fall below their target.
  - With Roam Studio settings for pink tags and dates (pink-900 on cyan-300
    light, pink-100 on cyan-700 dark), 0 of 96,184 pair checks fail. Before,
    that dark pair (4.56:1 in Roam Studio) dropped to 1.79:1 under Tokyo Night.
  - Minimal's *black* scheme also has 0 failures.
  - 101,400 further pair checks were skipped because they go through tokens
    the themes redeclare on other elements (see above).
- **Anchors:** page background and body text equal the Omarchy `background`
  and `foreground` in 240 of 240 theme/palette combinations.
- **Accent:** `--rs-accent` is the exact Omarchy accent in 228 of 240
  combinations. The other 12 come from three palettes whose accent is below
  4.5:1 on their own background (catppuccin-latte 4.34, miasma 3.86, rose-pine
  3.14). Minimal, Catppuccin, Everforest and Solarized use the accent as text on
  fills, so there the pair guard strengthens it. Everywhere it stays at or above
  the 3:1 UI threshold.

A headless Chromium 158 run checked the built `extension.js` with no network, a
fake bridge, real Minimal and Quattro themes from that commit and the pinned
Blueprint CSS at the time. It ran two cases: Omarchy dark on a light OS, and Omarchy light
on a dark OS. It confirmed:

- `#blueprint-css` is suppressed whether it loads before or after Roam Studio,
  in both engines, and is restored on pause and unload;
- the mode class follows Omarchy, not the OS, and the computed page background
  and body text are exactly the Omarchy `background` and `foreground`;
- the pink/cyan custom tag pair reaches 4.89:1 (dark) and 4.91:1 (light);
- Roam Studio's native `sheet.disabled` probe on `#roamstudio-settings` reads
  the recolored theme default, re-enabling restores the recolored setting, and
  no stale sheet stays enabled;
- `not (max-width: -1px)` matches and nested `light-dark()` resolves per
  `color-scheme`, which the media rewrite and the rule-local fixes rely on;
- unload with a bridge reconnect pending opens no new connection and leaves
  `<html>` exactly as it was.

`npm test` does not need a browser: its DOM stand-in follows the CSSOM and
MutationObserver behavior above (new sheets on text changes, `sheet.disabled`,
`takeRecords()`, old values).

### Known limits

- Roam Studio's color-picker swatches probe computed colors, so while following
  they show the Omarchy-mapped colors.
- Root token rules keyed on `<html>`'s `[class]` or `[style]` *attributes* (not
  classes) are ignored when resolving anchors. Roam Studio does not use them.
- If recoloring ever fails, the mirror is removed, Roam Studio's theme is
  re-enabled and its own settings text is put back. Roam Studio's own colors
  stay, still with the Omarchy light/dark mode. The failure is keyed by every
  input: palette, both sheets' revisions and the root state. The same inputs
  are not retried, and any change retries. The status reads
  `… · Roam Studio · own colors (recolor failed)`, and one warning is logged per
  failing set of inputs.

## Blueprint fallback: palette conversion and upstream inventory

The build tokenizes the **pinned local source** in `src/themes/blueprint.css`,
then appends `src/palette.css`, and inlines the finished stylesheet into
`extension.js`. The upstream CSS is kept byte-for-byte as the reviewable
original/fallback inventory. For this engine, Roam does not receive the
converter or rewrite colors at runtime. (Roam Studio mode above is the one
runtime transfer.) `extension.js` injects the stylesheet only while a validated
local Omarchy palette is active on Linux. `src/blueprint.mjs` and
`src/upstream.mjs` are build-time modules only.

The vendored stylesheet is pinned to
[`fc84719`](https://github.com/rcvd/blueprint/commit/fc847194fee8ac029be34ef7edd94b7f3d394220).
The tokenizer wraps 6,684 color expressions, 98 references to Roam's color
variables and 14 inversion filters in the original rules. A changed upstream
source hash fails the build and requires a new review.

### Role decisions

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
| Import, export and file transfer dialogs | Semantic surface, text, border and state roles for the custom properties Roam consumes |
| Callouts | Ink and background tints for their individual intent colors |
| Roam Agent Chat | Contrasting send and stop states, pickers, history and composer text, and status ink and glows for run cards |

Optional terminal shades remain valid source fields, but are not automatically
promoted to body text or large panel surfaces. Dark-mode elevation can use
`darker_background`. Available bright red/yellow/green/cyan/blue/magenta fields
feed their dark-mode semantic roles, falling back to their normal names.

Every replaced value retains its exact original literal as a `var()` fallback.
Pausing sync removes the bundled stylesheet and restores the previous
appearance, including standalone Blueprint if it was active.

### Mode authority and content boundaries

All 193 `prefers-color-scheme: dark` blocks (1,597 rules) are retained and gated with a
zero-specificity `:where(:not(html[data-omarchy-active="true"], ...))` selector
while local following is active. The tokenizer matches each auto-dark selector
and its declarations against explicit dark rules, accounting for upstream's
`:where(html:not(.bp3-light))` and root-scoped forms. It emits 1,398 rules
for selectors without an exact counterpart. Those copies match only while
following an Omarchy dark palette and preserve the original selector specificity
and cascade position. The extension's `bp3-light`/`bp3-dark` classes and
`color-scheme` select the matching `light-dark()` branch independently of the OS.
Responsive media, layout, fonts, spacing and declaration order stay intact.

Blueprint's top-bar run-card gradient supplies four arguments to one
`light-dark()` call. The active palette provides valid gradient stops for that
card. The round-trip test recovers the entire original stylesheet, including
both branches of each `light-dark()` expression and the original gradient.

Every original inversion filter resolves to `none` while following so direct
diagram/graph colors are not inverted twice. Authored diagram fills, edge
colors, SVGs, images, Mermaid content, and color-picker swatches are not
rewritten or counter-inverted.

Intentionally preserved color values:

- 8 foreground and background values in authored yellow highlight rules.
- 1 white background for WorkBench embedded HTML documents.
- 298 fully transparent colors in invisible shadows and gradient endpoints.
- 4 Zotero-Roam legacy comma-separated HSL channel tuples (their actual
  color-valued custom properties and Blueprint plugin UI rules are tokenized).

## Releasing a bridge update

Publish the reviewed bridge source first. Set `config.releaseRef` in
`package.json`, the installer default and the README links and commands
to the same full commit SHA. The install command passes that SHA through
to the Python download. A one-off build accepts `ROAM_OMARCHY_REF` with
a full SHA. The separate Depot listing pins the extension commit that
contains those references.
