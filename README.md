# Omarchy Theme Sync

[Version 0.10.0 · Changelog](https://github.com/harpreetchima/roam-omarchy-theme/blob/main/CHANGELOG.md)

Change your [Omarchy](https://github.com/omacom/omarchy) desktop theme and
[Roam Research](https://roamresearch.com) follows. Text, links, highlights,
backgrounds and light or dark mode update together, without a reload.
Your other devices keep their own look.

**Requires Omarchy Linux and a separate, persistent local service.**
Roam Depot installs only the extension. You run a terminal command once per
Linux user to install the bridge. It starts at login and **keeps running
when Roam is closed or the extension is paused or uninstalled**.
[Remove the bridge separately](#uninstall) when you no longer need it.

## Demo

[Watch the 20-second demo on GitHub](https://github.com/harpreetchima/roam-omarchy-theme#demo)
to see a desktop theme change in Blueprint and Roam Studio.

https://github.com/user-attachments/assets/239730a4-03db-4788-bc81-c24a7384625c

## Choose your layout

- **With [Roam Studio](https://github.com/rcvd/RoamStudio)**, keep your
  chosen theme, fonts, spacing, icons and modules. Omarchy supplies the
  colors and controls light and dark mode. Roam Studio's mode switch stays
  hidden while sync is on.
- **Without Roam Studio**, the extension uses a bundled copy of Alexander
  Rink's [Blueprint](https://github.com/rcvd/blueprint). You don't need to
  install a theme.

You can switch Roam Studio themes or turn Roam Studio on and off while sync
is running. If you already have standalone Blueprint, sync temporarily
disables its stylesheet and restores it when you pause or unload sync.

## Install

### 1. Add the extension to your graph

In **Roam Depot**, search for **Omarchy Theme Sync** and click **Install**.
If you already installed it, go straight to step 2. Repeat this step for
each graph where you want sync.

If the listing isn't available yet, see [Testing in Developer Mode](#testing-in-developer-mode).
Remove any Developer Mode copy before switching to the Depot version.

### 2. Install the bridge once on your Linux desktop

The bridge needs Python 3, systemd and an Omarchy CLI that supports
`omarchy theme color --all` and `omarchy hook install`. No root privileges
are needed. If you already have a working bridge, skip to step 3.

The command below downloads and runs a shell script. You can review the
[installer](https://github.com/harpreetchima/roam-omarchy-theme/blob/0bc33ae84212aafb2b262bb880c1e53ad27a399c/scripts/install-bridge)
and [Python bridge](https://github.com/harpreetchima/roam-omarchy-theme/blob/0bc33ae84212aafb2b262bb880c1e53ad27a399c/scripts/omarchy-bridge.py)
at the pinned commit before running it in your terminal.

```sh
curl -fsSL https://raw.githubusercontent.com/harpreetchima/roam-omarchy-theme/0bc33ae84212aafb2b262bb880c1e53ad27a399c/scripts/install-bridge | ROAM_OMARCHY_REF=0bc33ae84212aafb2b262bb880c1e53ad27a399c bash
```

The installer starts and enables a systemd user service and registers an
Omarchy theme change hook. It installs these files in your home directory.

| File | Purpose |
| --- | --- |
| `~/.local/lib/roam-omarchy-theme/omarchy-bridge.py` | Reads the desktop palette |
| `~/.config/systemd/user/roam-omarchy-bridge.service` | Starts and supervises the bridge |
| `~/.config/omarchy/hooks/theme-set.d/20-roam-omarchy-bridge` | Signals the bridge when you change themes |

### 3. Check the connection

Open **Settings → Extensions → Omarchy Theme Sync** in Roam Desktop or your
browser. Click **Retry** if needed. **Connected** shows the current mode and
layout. Pick a different theme in the Omarchy menu to see Roam update.

## Controls and troubleshooting

- To pause or resume, run **Omarchy Theme Sync: Toggle on this device** in
  the command palette (`Ctrl-P`). Pausing restores Roam's previous appearance
  and closes the connection. The service stays installed.
- **Bridge not running** means Roam couldn't connect. Check
  `systemctl --user status roam-omarchy-bridge.service` and click **Retry**.
  Roam can keep using the last palette cached on this device while offline.
- **Omarchy palette unavailable** means the bridge couldn't read a valid
  palette. Check that `omarchy theme color --all` prints the mode and colors.
- The default port is `47391`. To change it, run the local installer with
  `--port <number>` and enter the same number in the extension settings.

## Uninstall

**Removing sync from just one graph?** Uninstall it in that graph's Roam
Depot settings. Keep the bridge and saved preferences for your other graphs.

For a complete uninstall, follow these steps in order.

1. **Clear local data.** In **Settings → Extensions → Omarchy Theme Sync**,
   click **Clear local data**. This pauses sync in open tabs and forgets
   the palette, port and on/off setting across graphs in this browser
   profile. Repeat in Roam Desktop and any other browser profiles you used.
   Click **Copy uninstall command** for step 3.
2. **Uninstall the extension before reloading.** Open **Settings → Roam Depot**
   and uninstall Omarchy Theme Sync from each graph. Remove any test copies
   under **Developer Extensions**. Unloading restores your previous theme
   and closes the connection. Updates and reloads normally preserve your
   preferences. Reloading a copy after clearing its data restarts sync
   with the defaults.
3. **Remove the bridge.** Run the command below in a terminal on each
   Linux desktop where you installed it. The
   [uninstaller](https://github.com/harpreetchima/roam-omarchy-theme/blob/0bc33ae84212aafb2b262bb880c1e53ad27a399c/scripts/uninstall-bridge)
   stops and disables the service and removes the service file, hook and
   bridge script.

```sh
curl -fsSL https://raw.githubusercontent.com/harpreetchima/roam-omarchy-theme/0bc33ae84212aafb2b262bb880c1e53ad27a399c/scripts/uninstall-bridge | bash
```

If the uninstaller reports a systemd error, check
`systemctl --user status roam-omarchy-bridge.service`, resolve the error
and run the uninstaller again. You can safely repeat the command.

## What crosses the connection

On Linux desktops, the enabled extension tries to connect to
`http://127.0.0.1:47391/events` when a graph loads, using your chosen port
if you changed it. If the bridge is absent, it retries up to five times.
On macOS, Windows, iOS and Android it makes no connection or style changes.

The bridge listens only on `127.0.0.1`. It runs `omarchy theme color --all`
at startup and refreshes when the theme hook sends `SIGUSR1`. Browser access
via CORS is limited to `https://roamresearch.com` and its immediate HTTPS
subdomains. Local programs can also read the palette.

Roam receives the mode and up to 26 named hex colors through an event stream.
Both sides validate the palette. The bridge never receives graph content or
delivers JavaScript or CSS. The extension stores the last valid palette,
port and on/off setting in local browser or desktop app storage. It makes
no edits to your graph or `roam/css`.

## Testing in Developer Mode

For a test build, enable **Developer Mode** in **Settings → Roam Depot**,
click **Load extension** and enter the following URL.

```text
https://harpreetchima.github.io/roam-omarchy-theme/
```

To build locally, run `./build.sh` to generate `extension.js` without npm
dependencies. Load the repository folder in Developer Mode. Run `npm test`
for offline extension and bridge tests.

From a local checkout, preview the bridge changes with
`scripts/install-bridge --dry-run` or `scripts/uninstall-bridge --dry-run`.
Omit `--dry-run` to apply the changes using the files in that checkout.

See the [design notes](https://github.com/harpreetchima/roam-omarchy-theme/blob/main/docs/design.md)
for palette mapping, contrast checks and how styles are restored.
[Report an issue](https://github.com/harpreetchima/roam-omarchy-theme/issues)
with your Omarchy version, Roam client, layout and connection status.

## Credits

Roam Studio mode recolors [Roam Studio](https://github.com/rcvd/RoamStudio)
at runtime. No Roam Studio code or CSS is bundled here.

The fallback uses **Blueprint** by Alexander Rink (MIT license, pinned at
[fc84719](https://github.com/rcvd/blueprint/commit/fc847194fee8ac029be34ef7edd94b7f3d394220)).
See the [original Blueprint documentation](https://github.com/harpreetchima/roam-omarchy-theme/blob/main/docs/upstream-blueprint.md)
for upstream information and support links.
