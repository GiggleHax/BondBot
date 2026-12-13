# Desktop icons

The shared editable source and export notes are in
[`packages/ui-tokens/assets`](../../../packages/ui-tokens/assets/README.md).

Mac packaging requires Xcode 26 or newer. Electron builder compiles `BondBot.icon`
(the BondBot skull; iOS keeps `Rakazo.icon`) into `Assets.car` for Tahoe and generates `icon.icns` for older macOS versions.
`icon-macos.png` is the matching development export with Dock margins.

`icon.png` and `icon.ico` are the matching skull exports for Linux and Windows.
`BondBot.icon`, `icon-macos.png` and `app-icons/default-macos.png` are made from `icon.png`,
scaled with nearest-neighbour so the pixel art stays sharp.
Refresh them with `pnpm --filter @rakazo/ui-tokens export:brand`.
