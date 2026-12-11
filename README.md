# TabCrate

Local-first, high-density browser tab and session manager. Save entire windows into crates, search saved tabs, and restore sessions without accounts or cloud lock-in.

**Live site:** [https://tabcrate.pages.dev](https://tabcrate.pages.dev)

## Features

- **3-pane workspace** — sidebar crates, center canvas, and a live Open Tabs drawer.
- **4-column high-density tab grid** — scan dozens of saved tabs at a glance.
- **Live Open Tabs drawer** — one-click save all with optional close-after-saving.
- **⌘K search** — jump to any saved crate or tab instantly.
- **100% local storage with JSON export/import** — no accounts, no sync paywalls, no tracking.

## Install Locally (Chrome / Edge / Brave)

TabCrate is a Manifest V3 extension. Install the unpacked build from the `extension/` directory:

1. Open `chrome://extensions` in Chrome or Brave, or `edge://extensions` in Edge.
2. Toggle **Developer mode** on.
3. Click **Load unpacked** and select the `extension/` folder from this repository.
4. Open a new tab to launch TabCrate.

## Repository Structure

```text
TabCrate/
├── extension/          # Manifest V3 browser extension source
│   ├── manifest.json
│   ├── background.js
│   ├── script.js
│   ├── style.css
│   └── icons/
├── index.html          # Public landing page
├── privacy.html        # Privacy policy
├── changelog.html      # Release notes
├── LICENSE
└── README.md
```

## License

Released under the MIT License. See [LICENSE](LICENSE) for details.
