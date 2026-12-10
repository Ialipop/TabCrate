# TabCrate

A fast, local-first, dark-mode visual tab and session manager built with plain HTML, CSS, and vanilla JavaScript — zero external frameworks, libraries, or build steps.

## Features

- **Local-First & Unlimited:** All collections and tab cards are stored automatically in `localStorage` (`tabcrate_data_v1`) with no artificial tab limits.
- **Visual Crates & Card Grid/List:** Organize tabs into collapsible horizontal crates with a responsive card grid or compact list view.
- **Instant Search:** Real-time filtering across all collections by title or URL (press `/` to focus search; empty crates hide automatically while searching).
- **Quick Capture:**
  - **Add Single Link:** Auto-prepends `https://` when omitted and derives a clean title if left blank.
  - **Bulk Paste:** Paste 20+ raw URLs at once (one per line) to extract valid links, skip blanks/duplicates, and generate cards in one click.
- **Drag & Drop:** Reorder cards within a crate or move cards across crates with native HTML5 drag-and-drop.
- **One-Click Actions:** Inline crate renaming, copy URL with visual confirmation, **Open All** links in a crate (with confirmation for 10+ links), and automatic website favicons with an offline SVG fallback.
- **Portable Backups:** Export a timestamped `tabcrate-backup-*.json` file or import a backup to merge or replace your workspace.
- **XSS-Safe Rendering:** Escapes user-supplied titles/URLs and restricts links to `http:` / `https:`.

## Local Setup

No build tools or dependencies are required. Clone or download this repository and open `index.html` directly in your browser:

```bash
open index.html
```

Or serve it with any static file server if preferred:

```bash
python3 -m http.server 8080
```

## Screenshot

> *Screenshot placeholder — add an updated capture of your TabCrate board here.*
>
> `![TabCrate Screenshot](screenshot.png)`

## License

MIT — see [LICENSE](LICENSE) for details.
