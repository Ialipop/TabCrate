TabCrate

Local-first, high-density browser tab and session manager. Save entire windows into crates, search saved tabs, and restore sessions without accounts or cloud lock-in.

Live site: https://tabcrate.pages.dev

Features

- 3-pane workspace: sidebar crates, center canvas, and a live Open Tabs drawer.
- 4-column high-density tab grid for scanning dozens of saved tabs at a glance.
- Live Open Tabs drawer with one-click save all and optional close-after-saving.
- ⌘K search across every saved crate and tab.
- Local storage with JSON export/import; no accounts, no sync paywalls, no tracking.

Install Locally (Chrome / Edge / Brave)

TabCrate is a Manifest V3 extension. Install the unpacked build from the extension/ directory:

1. Open chrome://extensions (Chrome/Brave) or edge://extensions (Edge).
2. Toggle Developer mode on.
3. Click Load unpacked and select the extension/ folder from this repository.
4. Open a new tab to launch TabCrate.

Repository Structure

- extension/ — Manifest V3 browser extension source (manifest.json, background.js, script.js, style.css, icons/).
- index.html — public landing page (Tailwind-based static site).
- privacy.html — privacy policy.
- changelog.html — release notes.
- code.html — retained source copy of the landing page.

License

MIT. See LICENSE for details.
