# Omarchy Theme Sync

Omarchy Theme Sync brings your [Omarchy Linux](https://github.com/omacom/omarchy)
desktop colors to [Roam Research](https://roamresearch.com). Switch from
Tokyo Night to Catppuccin Latte and the page goes from dark to light. Text,
links and highlights update without a reload.

**Requires a separate Linux service.** The *bridge* is a small program that
reads the desktop colors and sends them to Roam on this computer. It never
receives your notes. You install it once per Linux user. It starts at login
and **keeps running after you close Roam, pause sync or uninstall the extension**.
You can
[remove the bridge separately](#uninstall).

[Install](#install) · [Troubleshooting](#controls-and-troubleshooting) ·
[Version 0.10.0 · Changelog](https://github.com/harpreetchima/roam-omarchy-theme/blob/main/CHANGELOG.md) ·
[Technical reference](#technical-reference)

## Demo

See the same page change in Blueprint and Roam Studio. If the player doesn't
appear here, [watch the 20-second demo on GitHub](https://github.com/harpreetchima/roam-omarchy-theme#demo).

https://github.com/user-attachments/assets/239730a4-03db-4788-bc81-c24a7384625c

## Choose your layout

- **Start with Blueprint.** The extension includes Alexander Rink's
  [Blueprint](https://github.com/rcvd/blueprint) layout. No other extension
  is required.
- **Keep [Roam Studio](https://github.com/rcvd/RoamStudio).** If it's active,
  your chosen theme keeps its fonts, spacing, icons and modules. Omarchy
  controls colors and light or dark mode, so Roam Studio's mode switch stays
  hidden while sync is on.

You can change Roam Studio themes or turn Roam Studio on and off without
reloading. If you also have standalone Blueprint installed, sync temporarily
disables its stylesheet and restores it when you pause or unload sync.

## Install

### 1. Add the extension to your graph

In a graph you can edit, open **Roam Depot**, search for **Omarchy Theme Sync**
and click **Install**. Repeat for each graph where you want sync.

If the listing isn't available yet, use [Developer Mode](#testing-in-developer-mode).
Remove any test copy before switching to the Depot version.

### 2. Install the bridge once on your Linux desktop

Skip this step if the bridge is already running. You'll need Bash, curl,
Python 3, systemd and an Omarchy installation that supports
`omarchy theme color --all` and `omarchy hook install`.

This command downloads and runs a shell script. It starts and enables
`roam-omarchy-bridge.service` and installs a hook that tells the bridge
when you change themes. You can review the exact
[installer](https://github.com/harpreetchima/roam-omarchy-theme/blob/0bc33ae84212aafb2b262bb880c1e53ad27a399c/scripts/install-bridge)
and [Python bridge](https://github.com/harpreetchima/roam-omarchy-theme/blob/0bc33ae84212aafb2b262bb880c1e53ad27a399c/scripts/omarchy-bridge.py)
first. Run it from any directory in your terminal, without `sudo`.

```sh
curl -fsSL https://raw.githubusercontent.com/harpreetchima/roam-omarchy-theme/0bc33ae84212aafb2b262bb880c1e53ad27a399c/scripts/install-bridge | ROAM_OMARCHY_REF=0bc33ae84212aafb2b262bb880c1e53ad27a399c bash
```

When the bridge responds on the default port, you'll see this message.

```text
Omarchy bridge is live on http://127.0.0.1:47391
```

### 3. Check the connection

In Roam Desktop or your browser, open **Settings** and select **Omarchy Theme Sync**
under **Extension Settings**. Turn on **Follow Omarchy palette** if it's paused.
Click **Retry** if the bridge hasn't connected.

Look for a status such as **Connected · dark · Blueprint**. Open a page with
text and switch from a dark theme to a light one in Omarchy. Roam's status
should change to **light** and the page colors should follow. Your graph
and `roam/css` stay untouched.

## Testing in Developer Mode

In **Settings → Roam Depot**, enable **Developer Mode**, click **Load extension**
and enter the URL below. This loads the latest build from the project's
`main` branch on this client. Continue with [bridge setup](#2-install-the-bridge-once-on-your-linux-desktop).

```text
https://harpreetchima.github.io/roam-omarchy-theme/
```

## Controls and troubleshooting

Use **Follow Omarchy palette** in settings or press `Ctrl-P` and run
**Omarchy Theme Sync: Toggle on this device**. Pausing closes the connection
and restores Roam's previous appearance. Resume to follow your desktop again.

| What you see | What to do |
| --- | --- |
| **Bridge not running** | Run `systemctl --user status roam-omarchy-bridge.service` in a terminal. Check that **Bridge port** matches the service (default `47391`), then click **Retry**. Roam keeps the last saved palette while disconnected. |
| **Omarchy palette unavailable** | Run `omarchy theme color --all`. Check for a mode, background and foreground. Once those are present, select the theme again in Omarchy. |
| **Roam Studio · own colors (recolor failed)** | Roam Studio keeps its own colors. Change the theme or the affected color setting to retry. |
| **Inactive (Omarchy runs on Linux)** | Sync makes no connection or appearance changes on macOS, Windows, iOS or Android. |

## Uninstall

**Removing sync from one graph?** Uninstall it in that graph's Roam Depot
settings. Keep the bridge and local data if you still use sync in other graphs.

For a complete removal, follow these steps in order.

1. **Clear saved data before uninstalling.** In Omarchy Theme Sync settings,
   click **Clear local data**. This pauses sync and forgets the palette, port
   and on/off setting across graphs in this browser profile. Repeat in Roam
   Desktop and each browser profile you used. Look for **Local data cleared ·
   Paused until reload**. You can now click **Copy uninstall command**.
2. **Remove the extension before reloading.** Uninstall it in **Settings →
   Roam Depot** for each graph. Remove test copies under **Developer Extensions**.
   A reload after clearing data would restart sync with the defaults.
3. **Remove the bridge on each Linux desktop.** From any directory, run the
   copied command or the one below as the user who installed it. The
   [uninstaller](https://github.com/harpreetchima/roam-omarchy-theme/blob/0bc33ae84212aafb2b262bb880c1e53ad27a399c/scripts/uninstall-bridge)
   stops and disables the service and removes its unit file, hook and Python script.

```sh
curl -fsSL https://raw.githubusercontent.com/harpreetchima/roam-omarchy-theme/0bc33ae84212aafb2b262bb880c1e53ad27a399c/scripts/uninstall-bridge | bash
```

If systemd reports an error, check `systemctl --user status roam-omarchy-bridge.service`,
resolve the error and run the uninstaller again.

## Help and contributions

[Report a problem](https://github.com/harpreetchima/roam-omarchy-theme/issues)
with your Omarchy version, Roam client, layout, connection status and steps
to reproduce it. For a code change, [build and test locally](#build-and-test),
then open a pull request describing the visible change and how you checked it.

## Technical reference

### Build and test

From the repository root, use Bash, Node.js 22 (the CI version), npm and
Python 3 at `/usr/bin/python3`. No npm dependencies or live Omarchy service
are needed for the build or automated tests.

```sh
./build.sh
node --input-type=module --check < extension.js
npm test
```

The build prints `Built extension.js` and writes the self-contained module at
the repository root. The syntax check is silent on success. Both the Node
and Python suites must pass. Edit the sources below and rebuild after changes.
The generated `extension.js` is ignored by Git.

| Change | Implementation | Focused checks |
| --- | --- | --- |
| Connection, settings, theme selection and cleanup | `src/extension.js.tpl` | `node --test tests/extension.test.cjs` |
| Roam Studio color transfer and contrast | `src/roamstudio.mjs` | `node --test tests/roamstudio.test.cjs` |
| Bundled Blueprint colors and upstream integrity | `src/blueprint.mjs`, `src/palette.css`, `src/upstream.mjs` | `node --test tests/blueprint.test.mjs` |
| Palette validation, HTTP, event stream and installer pins | `scripts/omarchy-bridge.py`, `scripts/install-bridge` | `/usr/bin/python3 -m unittest discover -s tests -p 'test_omarchy_bridge.py'` |
| Service removal, partial installs and retries | `scripts/uninstall-bridge` | `/usr/bin/python3 -m unittest discover -s tests -p 'test_bridge_uninstall.py'` |

The extension tests simulate Roam and the DOM. The Python tests use a temporary
loopback server and simulate service management. For a manual check, use
**Load extension** in Developer Mode and select the checkout folder instead of
the Pages URL. Switch between light and dark palettes with Roam Studio on and
off. Pause and unload the extension to check that the previous styles return.

### What crosses the connection

On Linux, an enabled copy opens an `EventSource` to
`http://127.0.0.1:47391/events` when the graph loads. The bridge reads
`omarchy theme color --all` at startup. The installed theme hook sends
`SIGUSR1` to refresh the palette. A change produces a server-sent event.

- A `palette` event carries `version: 1`, a `light` or `dark` mode and up to
  26 named `#rrggbb` colors. Both sides require `background` and `foreground`.
  Keep the Python and JavaScript color lists in sync.
- An `unavailable` event means the bridge couldn't resolve a palette. On a
  connection error the client retries after 1, 2, 5, 10 and 30 seconds.
- The bridge binds only to `127.0.0.1`. It accepts browser origins on
  `https://roamresearch.com` and its immediate HTTPS subdomains. Local programs
  can also read the palette. The bridge receives no graph content and supplies
  no JavaScript or CSS.

To check the default endpoint from any directory, run the following command.
A healthy bridge returns JSON with the mode and colors.

```sh
curl -fsS http://127.0.0.1:47391/palette.json
```

### Service files and configuration

| Installed file | Purpose |
| --- | --- |
| `~/.local/lib/roam-omarchy-theme/omarchy-bridge.py` | Reads and serves the palette |
| `~/.config/systemd/user/roam-omarchy-bridge.service` | Starts and supervises the bridge |
| `~/.config/omarchy/hooks/theme-set.d/20-roam-omarchy-bridge` | Signals the service on theme changes |

From the repository root on Omarchy, preview the file changes without
modifying your installation.

```sh
scripts/install-bridge --dry-run
scripts/uninstall-bridge --dry-run
```

Changing the port reinstalls and restarts the service using the checkout's
bridge and hook. For example, run `scripts/install-bridge --port 47400` from
the repository root, set **Bridge port** to `47400` in Roam and click
**Apply**. Valid ports are `1024` through `65535`.

### Runtime and state

`src/extension.js.tpl` exports `onload` and `onunload` on the default object.
Only the newest copy on a page runs. Its `reconcile()` function selects the
layout when the palette or a watched stylesheet changes.

- With `#roamstudio-theme` present, sync disables the source sheet, adds a
  recolored copy and recolors `#roamstudio-settings` in place.
- Otherwise it injects the bundled Blueprint stylesheet. The build verifies
  the original `src/themes/blueprint.css` against the hash in `src/upstream.mjs`
  before mapping colors to palette variables.

Roam [uses the same unload hook](https://roamdocs.fyi/developer-documentation/roam-depot-extension-api)
when you update, reload, disable or uninstall an extension. Sync releases its styles,
observers, timers and connection. Preferences survive until **Clear local data**
removes the `localStorage` keys `roam-omarchy-theme:enabled`,
`roam-omarchy-theme:port` and `roam-omarchy-theme:palette`.
The [design notes](https://github.com/harpreetchima/roam-omarchy-theme/blob/main/docs/design.md)
explain color mapping, contrast checks, known limits and stylesheet restoration.

### Builds and distribution

`scripts/build.mjs` and `scripts/render.mjs` combine the template, color
transfer code, styles and license. `package.json` sets `config.releaseRef` to
the full commit SHA used for the bridge commands. A build can override it
with `ROAM_OMARCHY_REF`. Follow the
[bridge update procedure](https://github.com/harpreetchima/roam-omarchy-theme/blob/main/docs/design.md#releasing-a-bridge-update)
when changing that pin.

`.github/workflows/ci.yml` builds and tests pull requests. On pushes to
`main`, `.github/workflows/deploy.yml` publishes `extension.js`, `README.md`
and `CHANGELOG.md` to GitHub Pages. [Roam Depot](https://roamdocs.fyi/developer-documentation/roam-depot-extensions)
builds the separate extension revision named by `source_commit` in
`extensions/harpreetchima/roam-omarchy-theme.json` in the Depot repository.

### Credits

Omarchy Theme Sync is [MIT licensed](https://github.com/harpreetchima/roam-omarchy-theme/blob/main/LICENSE).
The generated module credits Alexander Rink for the bundled
[Blueprint CSS](https://github.com/rcvd/blueprint/commit/fc847194fee8ac029be34ef7edd94b7f3d394220).
See [Blueprint's original README](https://github.com/harpreetchima/roam-omarchy-theme/blob/main/docs/upstream-blueprint.md)
for upstream support links. Sync reads Roam Studio styles from the running
app and never bundles them.
