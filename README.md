# Omarchy Theme Sync

Change your [Omarchy](https://github.com/omacom/omarchy) desktop theme and
[Roam Research](https://roamresearch.com) follows. Text, links, highlights,
backgrounds and light or dark mode update together, without a reload.
The palette stays on this Linux desktop. Your other devices keep their own look.

https://github.com/user-attachments/assets/239730a4-03db-4788-bc81-c24a7384625c

**Requires a persistent local service on Omarchy Linux.** You install it
separately, once per Linux user. The installer enables and starts
`roam-omarchy-bridge.service` under your user account and registers an Omarchy
theme change hook. The service starts automatically at login and **keeps
running when Roam is closed, paused or uninstalled**. [Remove the bridge
separately](#uninstall) when you no longer want it.

## Choose your layout

- **With [Roam Studio](https://github.com/rcvd/RoamStudio)**, keep the theme
  you picked, including its fonts, spacing, icons and modules. Omarchy supplies
  the colors and controls light and dark mode. Roam Studio's mode switch
  stays hidden while sync is on.
- **Without Roam Studio**, the extension uses a bundled copy of Alexander
  Rink's [Blueprint](https://github.com/rcvd/blueprint). No separate theme
  installation is needed.

Enable or disable Roam Studio to switch layouts live. If you already use
standalone Blueprint, you can leave it installed for other devices. Sync
temporarily disables its stylesheet on this desktop and restores it when
you pause or unload the extension.

## Install

### 1. Install the bridge on your Linux desktop

The bridge uses Python 3, systemd and the Omarchy CLI. It needs no root
privileges. The command below downloads and runs a shell script. You can
inspect the [installer](https://github.com/harpreetchima/roam-omarchy-theme/blob/40db10aaa14533d8d4c0ace84eec1c559bdfeecc/scripts/install-bridge)
and [Python bridge](https://github.com/harpreetchima/roam-omarchy-theme/blob/40db10aaa14533d8d4c0ace84eec1c559bdfeecc/scripts/omarchy-bridge.py)
at the pinned commit before running it in your terminal.

```sh
curl -fsSL https://raw.githubusercontent.com/harpreetchima/roam-omarchy-theme/40db10aaa14533d8d4c0ace84eec1c559bdfeecc/scripts/install-bridge | ROAM_OMARCHY_REF=40db10aaa14533d8d4c0ace84eec1c559bdfeecc bash
```

From a local checkout, run `scripts/install-bridge --dry-run` to preview the
changes, then `scripts/install-bridge` to use the files in that checkout.

The installer places three files in your home directory.

| File | Purpose |
| --- | --- |
| `~/.local/lib/roam-omarchy-theme/omarchy-bridge.py` | Reads your current desktop palette |
| `~/.config/systemd/user/roam-omarchy-bridge.service` | Starts and supervises the bridge |
| `~/.config/omarchy/hooks/theme-set.d/20-roam-omarchy-bridge` | Tells the bridge when you change themes |

### 2. Load the extension in Roam

Omarchy Theme Sync is currently available for testing in Developer Mode.
In **Settings → Roam Depot**, enable **Developer Mode**, click **Load extension**
and enter the following URL.

```text
https://harpreetchima.github.io/roam-omarchy-theme/
```

Open **Settings → Extensions → Omarchy Theme Sync**. Look for **Connected**
with the current mode and layout. Pick a different theme in the Omarchy menu
to see Roam update. The extension works in Roam Desktop and in the browser.

## Controls and troubleshooting

- To pause or resume, run **Omarchy Theme Sync: Toggle on this device** in
  the command palette (`Ctrl-P`). Pausing restores Roam's previous appearance
  and closes the connection. The service stays installed.
- If the bridge is disconnected, run `systemctl --user status roam-omarchy-bridge.service`
  and click **Retry** in the extension settings. Roam can keep using the last
  palette cached on this device while the bridge is offline.
- The default port is `47391`. To change it, run the local installer with
  `--port <number>` and enter the same number in the extension settings.

## Uninstall

1. Disable or unload Omarchy Theme Sync in Roam. For a Developer Mode install,
   remove it from **Settings → Roam Depot → Developer Extensions**.
2. On each Linux desktop where you installed the bridge, run the
   [uninstaller](https://github.com/harpreetchima/roam-omarchy-theme/blob/40db10aaa14533d8d4c0ace84eec1c559bdfeecc/scripts/uninstall-bridge)
   below, or run `scripts/uninstall-bridge` from a local checkout. It stops
   and disables the user service and removes the service file, hook and bridge.

```sh
curl -fsSL https://raw.githubusercontent.com/harpreetchima/roam-omarchy-theme/40db10aaa14533d8d4c0ace84eec1c559bdfeecc/scripts/uninstall-bridge | bash
```

## What crosses the connection

The bridge listens only on `127.0.0.1`. It runs `omarchy theme color --all`
at startup and refreshes when the theme hook sends `SIGUSR1`. Browser access
via CORS is limited to `https://roamresearch.com` and its immediate HTTPS
subdomains. Local programs can also read the palette.

Roam receives the mode and up to 26 named hex colors through an event stream.
Both sides validate the palette. The bridge never receives graph content or
delivers JavaScript or CSS. Preferences and the last valid palette stay in
local browser storage.

## Development

Run `npm run build` or `./build.sh` to generate `extension.js` without npm
dependencies. Load the repository folder in Developer Mode for local testing.
Run `npm test` for offline extension and bridge tests.

When releasing a new bridge, publish its source first. Set `config.releaseRef`
in `package.json`, the installer default and the links and commands here to
the same full commit SHA. A one-off build accepts `ROAM_OMARCHY_REF` with
a full SHA. The install command passes that SHA through to the Python download.

See [design notes](docs/design.md) for palette mapping, contrast checks
and how Roam Studio and Blueprint styles are restored.

## Credits

Roam Studio mode recolors [**Roam Studio**](https://github.com/rcvd/RoamStudio)
(MIT license) at runtime. No Roam Studio code or CSS is bundled here, and the
transfer was checked against its themes at commit
[`c239da7`](https://github.com/rcvd/RoamStudio/commit/c239da732003788cc60f939a7352d405991bc372).

The fallback is built on **Blueprint** by Alexander Rink (MIT license, pinned base commit
[`fc84719`](https://github.com/rcvd/blueprint/commit/fc847194fee8ac029be34ef7edd94b7f3d394220)).
Upstream documentation and support links are preserved in
[docs/upstream-blueprint.md](docs/upstream-blueprint.md).
