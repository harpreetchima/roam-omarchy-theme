# Omarchy Theme

Follow your active [Omarchy](https://github.com/omacom/omarchy) Linux desktop
palette in [Roam Research](https://roamresearch.com). If you use
[Roam Studio](https://github.com/rcvd/RoamStudio), it recolors the Roam Studio
theme you picked. Otherwise it falls back to Alexander Rink's
[Blueprint](https://github.com/rcvd/blueprint) layout and component styling.

https://github.com/user-attachments/assets/239730a4-03db-4788-bc81-c24a7384625c

- **Device-local only:** Active exclusively on your Omarchy Linux desktop. On
  macOS, Windows, iOS, or Android, this extension stays completely inert and
  injects no CSS — it never writes colors or settings to your Roam graph.
- **Any Omarchy theme works:** No hardcoded theme list. Switches light/dark mode
  and all semantic colors live whenever you change your Omarchy theme.
- **Roam Studio mode:** While Roam Studio is active, only its **colors and
  light/dark mode** follow Omarchy. Everything else stays as you set it up in
  Roam Studio: the theme's layout (Quattro, Craft, Things, Minimal, Bear,
  Blueprint, Gruvbox, Catppuccin, Everforest, Solarized), fonts, sizes, spacing,
  underline styles, enabled modules, icon sets and contrast options. Roam
  Studio's own light/dark toggle is hidden while Omarchy decides the mode.
- **Blueprint fallback:** Without Roam Studio, the extension uses its bundled
  Blueprint styling in Omarchy colors. Keep normal Blueprint enabled for your
  other devices: in either mode, the extension suppresses `#blueprint-css` on
  your Omarchy desktop and restores it when paused or unloaded.
- **Live switching:** Enabling or disabling Roam Studio, switching its theme or
  changing its settings takes effect immediately, without reloading Roam.

## Setup

**Omarchy Theme is not in Roam Depot yet.** Until it is, load it in Developer
Mode:

1. In Roam, open **Settings → Roam Depot**, enable **Developer Mode**, click
   **Load extension**, and enter this URL (auto-starts on every graph open, no
   clone or build needed):

   ```text
   https://harpreetchima.github.io/roam-omarchy-theme/
   ```

   *(Alternatively, clone this repository, run `npm run build` / `./build.sh`, and
   load the local folder.)*
2. On your **Omarchy Linux desktop**, run the local bridge installer once (you
   can also copy this command inside **Settings → Extensions → Omarchy Theme**):

   ```sh
   curl -fsSL https://raw.githubusercontent.com/harpreetchima/roam-omarchy-theme/main/scripts/install-bridge | bash
   ```

   *(Or from a local clone: `scripts/install-bridge`.)*

Once it is published, step 1 becomes "install **Omarchy Theme** from
**Roam Depot**".

Roam connects automatically over loopback (`127.0.0.1:47391`) and switches
colors live whenever you run `omarchy theme set <theme>` or pick a theme in the
Omarchy menu. Works in both the **Roam Desktop app** and **web browsers** on
Omarchy.

## How it works

```text
omarchy theme set <theme>
  -> ~/.config/omarchy/hooks/theme-set.d/20-roam-omarchy-bridge (SIGUSR1)
  -> roam-omarchy-bridge.service (read-only 127.0.0.1:47391, zero polling)
  -> EventSource (/events) in Roam extension
  -> validates { mode, colors } and updates --omarchy-* CSS variables live
```

- **Read-only security boundary:** The local bridge binds strictly to
  `127.0.0.1` and allows CORS only for `https://roamresearch.com` and
  `https://<subdomain>.roamresearch.com`. It emits only `light`/`dark` plus up
  to 26 known palette keys from `omarchy theme color --all`, each a validated
  six-digit hex color (`background` and `foreground` are required). The
  extension validates the same keys again. No graph data ever leaves Roam, and
  no CSS or JavaScript is ever loaded from the bridge.
- **Zero polling:** The bridge sleeps at 0% CPU until Omarchy's `theme-set` hook
  sends `SIGUSR1`.
- **Roam Studio mode:** The extension reads Roam Studio's own theme
  (`#roamstudio-theme`) in the page and adds a copy where only color values are
  moved onto the Omarchy palette. Roam Studio's original is disabled while the
  copy is active. Roam Studio's settings (`#roamstudio-settings`) are recolored
  in place, so Roam Studio's own "Theme default" swatches keep working, and its
  own text is put back on pause or unload. Selectors, order and every non-color
  value stay byte-for-byte the same. Text, and text on a fill such as custom
  tag and date colors, keeps at least the smaller of WCAG AA (4.5:1), Roam
  Studio's own contrast, and your Omarchy theme's own foreground/background
  contrast. [docs/design.md](docs/design.md#contrast-guards) lists the few
  cases it cannot guard. If recoloring ever fails, Roam Studio keeps its own
  colors, and the status says so.
- **Why not an "Omarchy" theme inside Roam Studio?** Roam Studio's theme choice
  syncs through your graph, so picking it there would also change your Mac,
  Windows and phone devices. Keeping Omarchy here, device-local, means you can
  still switch Roam Studio themes for their fonts and layout everywhere.

## Controls

- **Settings → Extensions → Omarchy Theme:** Check connection status (for
  example `Connected · dark · Roam Studio`, `Connected · dark · Blueprint`, or
  `… · Roam Studio · own colors (recolor failed)`),
  toggle following on this device, copy bridge install/uninstall commands, or
  change the loopback port (all stored in `localStorage` only).
- **Command Palette (`Ctrl-P`):** `Omarchy Theme: Toggle on this device`.
- **Uninstall the local bridge:**
  ```sh
  curl -fsSL https://raw.githubusercontent.com/harpreetchima/roam-omarchy-theme/main/scripts/uninstall-bridge | bash
  ```

## Development

```sh
npm run build   # or ./build.sh — builds extension.js (zero npm dependencies)
npm test        # runs extension, Roam Studio transfer and bridge tests (offline, no browser)
```

To test, enable **Developer Mode** in **Settings → Roam Depot** and load this
repository folder after running `npm run build`.

## Releases: pin the bridge to the extension

The install command shown in the extension's settings fetches the bridge
scripts from a git ref of this repository. It defaults to `main`. Before
publishing a release (to Roam Depot or anywhere else), pin it to the release
tag, so the bridge people install matches the extension they run:

1. Tag the release, e.g. `git tag v1.0.0` and push the tag.
2. Build with the ref:
   - one-off: `ROAM_OMARCHY_REF=v1.0.0 npm run build`; or
   - persistent: set `"config": { "releaseRef": "v1.0.0" }` in
     `package.json`, then build.

   The environment variable wins over `package.json`. Refs are validated
   (letters, digits, `.`, `_`, `-`, `/`; no spaces or `..`).
3. The settings panel then shows:

   ```sh
   curl -fsSL https://raw.githubusercontent.com/harpreetchima/roam-omarchy-theme/v1.0.0/scripts/install-bridge | ROAM_OMARCHY_REF=v1.0.0 bash
   ```

   `install-bridge` downloads the bridge from that same ref. Use
   `ROAM_OMARCHY_REF` or `--ref` to pick one by hand, and `--dry-run` to see
   what would be installed.

See [docs/design.md](docs/design.md) for the Roam Studio palette transfer, the
Blueprint CSS tokenization, and the color-role mapping details.

## Credits

Roam Studio mode recolors [**Roam Studio**](https://github.com/rcvd/RoamStudio)
(MIT license) at runtime. No Roam Studio code or CSS is bundled here, and the
transfer was checked against its themes at commit
[`c239da7`](https://github.com/rcvd/RoamStudio/commit/c239da732003788cc60f939a7352d405991bc372).

The fallback is built on **Blueprint** by Alexander Rink (MIT license, pinned base commit
[`fc84719`](https://github.com/rcvd/blueprint/commit/fc847194fee8ac029be34ef7edd94b7f3d394220)).
Upstream documentation and support links are preserved in
[docs/upstream-blueprint.md](docs/upstream-blueprint.md).
