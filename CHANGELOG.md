# Changelog

## [Unreleased]

## [0.10.0] - 2026-12-19

Omarchy Theme Sync starts its release history at **0.10.0**.
[Earlier Developer Mode builds](https://github.com/harpreetchima/roam-omarchy-theme/blob/0021909b39cce242bd9b8976cdeab427313422dd/CHANGELOG.md)
used 1.x version numbers. If sync already works, you can keep your bridge
and settings.

**New users** need to [install the local bridge](https://github.com/harpreetchima/roam-omarchy-theme#install)
once per Linux user. It starts at login and keeps running after you close
Roam or uninstall the extension. [Remove the bridge separately](https://github.com/harpreetchima/roam-omarchy-theme#uninstall)
when you no longer need it.

### Added

- Change your Omarchy desktop theme to update Roam's text, links, highlights,
  backgrounds and light or dark mode without reloading the graph.
- Keep your Roam Studio theme's fonts, layout and modules. Without Roam Studio,
  sync uses the bundled Blueprint layout.
- Pause sync from the command palette or settings to restore your previous
  theme. Resume to follow the desktop again.
- If the bridge disconnects, Roam keeps the last palette saved on this device.
  Use **Retry** in settings to reconnect.
- **Clear local data** pauses sync and forgets the palette, port and on/off
  setting across graphs in the current browser profile or desktop app.

### Fixed

- Loading two copies of the extension no longer freezes Roam.
- The bridge uninstaller reports service errors and lets you retry an
  interrupted removal.

### Security

- The install and uninstall commands point to a specific Git commit so you
  can review the exact scripts before running them.
- The bridge listens only on this computer. It sends the color palette and
  mode to Roam and receives no graph content.

[Unreleased]: https://github.com/harpreetchima/roam-omarchy-theme/compare/v0.10.0...main
[0.10.0]: https://github.com/harpreetchima/roam-omarchy-theme/tree/v0.10.0
