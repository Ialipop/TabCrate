<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/header/grid.svg?title=TabCrate&subtitle=Save+and+organize+browser+tabs+into+clean+crates.&font=geist-mono&align=center&mode=dark&logo=https%3A%2F%2Fraw.githubusercontent.com%2FLalipopLabs%2FTabCrate%2Fmain%2Fextension%2Ficons%2Ficon128.png" />
  <img alt="TabCrate — Save and organize browser tabs into clean crates." src="https://shieldcn.dev/header/grid.svg?title=TabCrate&subtitle=Save+and+organize+browser+tabs+into+clean+crates.&font=geist-mono&align=center&mode=light&logo=https%3A%2F%2Fraw.githubusercontent.com%2FLalipopLabs%2FTabCrate%2Fmain%2Fextension%2Ficons%2Ficon128.png" />
</picture>

<p>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/badge/version-1.0.0-5E6AD2.svg?variant=ghost&size=xs&mode=dark" />
    <img alt="version 1.0.0" src="https://shieldcn.dev/badge/version-1.0.0-5E6AD2.svg?variant=ghost&size=xs&mode=light" />
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/badge/license-MIT-5E6AD2.svg?variant=ghost&size=xs&mode=dark" />
    <img alt="license MIT" src="https://shieldcn.dev/badge/license-MIT-5E6AD2.svg?variant=ghost&size=xs&mode=light" />
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/badge/Manifest_V3-Chrome_%26_Edge-5E6AD2.svg?variant=ghost&size=xs&mode=dark" />
    <img alt="Manifest V3, Chrome and Edge" src="https://shieldcn.dev/badge/Manifest_V3-Chrome_%26_Edge-5E6AD2.svg?variant=ghost&size=xs&mode=light" />
  </picture>
  <a href="https://tabcrate.pages.dev">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/badge/live-tabcrate.pages.dev-27A644.svg?variant=ghost&size=xs&mode=dark" />
      <img alt="live site" src="https://shieldcn.dev/badge/live-tabcrate.pages.dev-27A644.svg?variant=ghost&size=xs&mode=light" />
    </picture>
  </a>
</p>

[Live Site](https://tabcrate.pages.dev) · [Install](#installation-chrome--microsoft-edge) · [Report Bug](https://github.com/LalipopLabs/TabCrate/issues/new)

</div>

## Product Preview

<img src="assets/preview.png" alt="TabCrate workspace" width="100%" />

## Features

| Feature | What it does |
| --- | --- |
| Live Open Tabs drawer | Save every tab in the current window at once, optionally close them after saving, and remove duplicates. |
| 4-column crate grid | Collapsible crates with a grid/list toggle and drag-and-drop reorder or move across crates. |
| ⌘K search | Instant filtering across saved tabs, with color-tag filters in the left rail. |
| Local storage | Persisted in `chrome.storage.local`; export or import a JSON backup (merge or replace). |
| Fast capture | Add a single link or bulk-paste many URLs in one pass. |
| New Tab takeover | Replaces the new tab page; the toolbar icon opens or focuses the dashboard. |

## Installation (Chrome & Microsoft Edge)

1. Clone the repository:
   ```bash
   git clone https://github.com/LalipopLabs/TabCrate.git
   ```
2. Open `chrome://extensions` (Chrome) or `edge://extensions` (Edge).
3. Enable **Developer mode**.
4. Click **Load unpacked** and select the repository's `extension/` folder.
5. Open a new tab to launch TabCrate.

## Architecture

- **Extension (`extension/`)** — Manifest V3. `background.js` is the service worker that opens or focuses the dashboard; `index.html`, `script.js`, and `style.css` implement the new tab workspace and the `chrome.tabs` / `chrome.storage.local` logic. Permissions: `tabs`, `storage`.
- **Landing site (root)** — Static `index.html`, `privacy.html`, and `changelog.html` built with Tailwind via CDN. No build step; deployed to Cloudflare Pages.

## License

Released under the [MIT License](LICENSE).
