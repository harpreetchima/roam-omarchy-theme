# Omarchy Theme

Follow your active [Omarchy](https://github.com/omacom/omarchy) Linux desktop
palette in [Roam Research](https://roamresearch.com), built on Alexander Rink's
[Blueprint](https://github.com/rcvd/blueprint) layout and component styling.

- **Device-local only:** Active exclusively on your Omarchy Linux desktop. On
  macOS, Windows, iOS, or Android, this extension stays completely inert and
  injects no CSS — it never writes colors or settings to your Roam graph.
- **Any Omarchy theme works:** No hardcoded theme list. Switches light/dark mode
  and all semantic colors live whenever you change your Omarchy theme.
- **Works with stock Blueprint:** Keep normal Blueprint enabled for your other
  devices; this extension cleanly suppresses `#blueprint-css` on your Omarchy
  desktop and restores it when paused or unloaded.

## Setup

1. Install **Omarchy Theme** from **Roam Depot**.
2. On your **Omarchy Linux desktop**, run the local bridge installer once (you
   can also copy this command inside **Settings → Extensions → Omarchy Theme**):

   ```sh
   curl -fsSL https://raw.githubusercontent.com/harpreetchima/roam-omarchy-theme/main/scripts/install-bridge | bash
   ```

   *(Or from a local clone: `scripts/install-bridge`.)*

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
  `127.0.0.1`, allows CORS only for `https://roamresearch.com`, and emits only
  `light`/`dark` plus 26 validated six-digit hex colors from
  `omarchy theme color --all`. No graph data ever leaves Roam, and no CSS or
  JavaScript is ever loaded from the bridge.
- **Zero polling:** The bridge sleeps at 0% CPU until Omarchy's `theme-set` hook
  sends `SIGUSR1`.

## Controls

- **Settings → Extensions → Omarchy Theme:** Check connection status, toggle
  following on this device, copy bridge install/uninstall commands, or change
  the loopback port (all stored in `localStorage` only).
- **Command Palette (`Ctrl-P`):** `Omarchy Theme: Toggle on this device`.
- **Uninstall the local bridge:**
  ```sh
  curl -fsSL https://raw.githubusercontent.com/harpreetchima/roam-omarchy-theme/main/scripts/uninstall-bridge | bash
  ```

## Development

```sh
npm run build   # or ./build.sh — builds extension.js (zero npm dependencies)
npm test        # runs extension + bridge tests
```

To test before publishing to Roam Depot, enable **Developer Mode** in
**Settings → Roam Depot** and load this repository folder after running
`npm run build`.

See [docs/design.md](docs/design.md) for the CSS tokenization and color-role
mapping details.

## Credits

Built on **Blueprint** by Alexander Rink (MIT license, pinned base commit
[`25d98fa`](https://github.com/rcvd/blueprint/commit/25d98fab28d9343acba296b96bc377c339088aa1)).
Upstream documentation and support links are preserved in
[docs/upstream-blueprint.md](docs/upstream-blueprint.md).
