# Implementation TODO List: PowerPoint Parity Roadmap

- **Date**: 2026-12-24
- **Reference Spec**: [2026-12-24_slides_powerpoint-feature-parity.md](2026-12-24_slides_powerpoint-feature-parity.md)
- **Execution Rule**: Implement in ROI order (Least Effort + Highest Benefit first), validate with unit/typecheck/build checks, mark `[x]`, and commit each logical item separately.

---

## Track A — Complete Partially Implemented Features (`14` Full Completions)

- [x] **A-01 (`#66` · XS · High) — Presenter Timer Controls**: Add Pause/Resume, Reset, target-duration pace status (`on-track` / `warning` / `over`), and local wall-clock toggle to `#timer` (`index.astro`, `client.ts`, `styles.css`).
- [x] **A-02 (`#34` · XS · High) — Hyperlinks & Internal Slide-Jump Links**: Support safe external Markdown links `[label](https://...)` (`target="_blank" rel="noopener noreferrer"`) and internal `[Jump](#slide-id)` slide navigation across editor preview, presenter, audience, and exports (`render.ts`, `client.ts`, `export-player.ts`).
- [x] **A-03 (`#20` · XS–S · High) — Full 14-Theme Catalog**: Expand built-in themes from 4 (`signal`, `paper`, `midnight`, `forest`) to 14 curated light/dark themes (`slate`, `sand`, `ocean`, `ember`, `mono`, `nord`, `solar`, `rose`, `cobalt`, `emerald`) across compiler, UI selectors, and styles (`deck.ts`, `source-edit.ts`, `styles.css`).
- [x] **A-04 (`#5` · XS · Med-High) — Document Frontmatter Metadata**: Support `author`, `date`, `description`, and `tags` under `slides:` in YAML frontmatter, render `<meta>` tags in HTML/PDF exports, and surface metadata on library cards (`deck.ts`, `library.ts`, `export.ts`, `client.ts`).
- [x] **A-05 (`#11` · S · Very High) — Outline Slide Lifecycle (Duplicate, Delete, Reorder, Hide)**: Add source-backed `duplicateSlide`, `deleteSlide`, `moveSlide`, and `hidden="true"` slide-skip support with outline action controls (`deck.ts`, `source-edit.ts`, `presentation-model.ts`, `session.ts`, `export.ts`, `client.ts`).
- [x] **A-06 (`#24` · S · High) — Configurable Slide Aspect Ratios**: Support `slides.master.aspectRatio` (`16:9`, `16:10`, `4:3`, `A4`, `Letter`) across stage layout, ink `viewBox`, master settings, and PDF `@page` dimensions (`slide-options.ts`, `deck.ts`, `source-edit.ts`, `export.ts`, `client.ts`, `styles.css`).
- [x] **A-07 (`#2` · S · High) — Library Search, Sort & Static Cover Previews**: Add instant title/tag/author search + sort selector on `#library-page` and static Slide-1 cover previews on deck cards without script/network execution (`library.ts`, `host.ts`, `index.astro`, `client.ts`, `styles.css`).
- [x] **A-08 (`#4` · S · High) — Starter Deck Templates & 1-Click Sample Slide Insertion**: Add built-in/custom `~/.slides/templates/*.mdx` starter picker on deck creation and an *"Insert as slide"* action on the 21 Master sample cards (`library.ts`, `host.ts`, `master-samples.ts`, `index.astro`, `client.ts`).
- [x] **A-09 (`#22` · S · Med-High) — Per-Slide & Master Image/Pattern Backgrounds**: Support `backgroundImage="assets/..."`, `backgroundScrim` (`0`–`0.9`), and geometric SVG pattern backgrounds (`dots`, `grid`) on `slides.master` and `::slide` across all layouts and exports (`deck.ts`, `render.ts`, `source-edit.ts`, `export.ts`, `styles.css`).
- [x] **A-10 (`#33` · S–M · High) — Unified Editor Undo/Redo Stack + Ink Redo & Stroke Eraser**: Add bounded undo/redo history across source-backed UI actions (`Ctrl+Z` / `Ctrl+Y`), presenter ink redo (`Ctrl+Y`), and stroke-level eraser tool (`session.ts`, `render.ts`, `index.astro`, `client.ts`).
- [x] **A-11 (`#25` · M · High) — Local `woff2` Font Asset Bundling & Embedding**: Allow `assets/fonts/*.woff2` font declarations in `slides.master`, serving them over loopback/LAN and base64-embedding `@font-face` rules in HTML/PDF exports (`sample-image-reference.ts`, `deck.ts`, `session.ts`, `export.ts`, `render.ts`).
- [x] **A-12 (`#41` · M · High) — Rich Presentation Tables & CSV Table Fences**: Support GFM column alignment, compact/bordered/striped `<Table>` wrapper attributes, cell/row span tokens, and ` ```table ` inline CSV rendering (`render.ts`, `deck.ts`, `lint.ts`, `styles.css`).
- [ ] **A-13 (`#70` · M · Med-High) — Persistent Session Annotations Sidecar**: Allow saving and reloading per-slide/per-step ink strokes in a `<deck>.annotations.json` sidecar across presentation sessions alongside annotated PDF/HTML export (`library.ts`, `session.ts`, `host.ts`, `index.astro`, `client.ts`).
- [ ] **A-14 (`#76` · M · High) — WCAG 2.2 AA Accessibility Enhancements**: Enforce `prefers-reduced-motion`, keyboard-focusable chart data points/tables, explicit ARIA slide landmark reading order, and automated contrast/a11y verification tests (`render.ts`, `stage-view.ts`, `styles.css`, `tests/`).

### Bounded Partial Local Enhancements (Optional Safe Subset of Section 6.2)

- [ ] **A-15 (`#29` · XS · Med) — Extended Markdown Inline Formatting**: Support `~~strikethrough~~`, `^superscript^`, and `~subscript~` in `render.ts` without WordArt bloat.
- [ ] **A-16 (`#28` · S · Med) — Preview Inline Editing for Headings & Plain List Items**: Extend `editableLines` in `source-edit.ts` to allow direct preview wording fixes on `#` headings and plain `- ` / `1. ` list items.
- [ ] **A-17 (`#72` · S · Med-High) — Offline LAN Share SVG QR Code**: Render a zero-dependency local SVG QR code for the LAN audience URL in `#share-viewers` (`index.astro`, `client.ts`).

---

## Track B — Implementable Currently Missing Features (`24` Items — Backlog)

- [ ] **B-01 (`#61` · XS · Very High)** — Slide Transition Presets (`fade`, `slide`, `push`, `cut`)
- [ ] **B-02 (`#86` · XS–S · Very High)** — Export Slides as `PNG` / `JPG` / `SVG` Images
- [ ] **B-03 (`#38` · XS · Med-High)** — Typography Spacing Controls (`lineHeight`, `paragraphGap`, `letterSpacing`)
- [ ] **B-04 (`#15` · S · Very High)** — 2D Slide Sorter Thumbnail Grid + Drag-Reorder
- [ ] **B-05 (`#73` · S · High)** — Live Slide Show Magnifier / Pan-Zoom
- [ ] **B-06 (`#85` · S · High)** — PDF Handouts (`2/3/4/6`-up) & Printable Speaker Notes Pages
- [ ] **B-07 (`#35` · S · High)** — Editor Find & Replace + Opt-in Prose Spellcheck
- [ ] **B-08 (`#46` · S–M · Very High)** — Advanced ECharts Suite (Stacked Bar, Combo, Histogram, Boxplot, Heatmap, Waterfall, Funnel, Radar, Treemap)
- [ ] **B-09 (`#47` · S–M · High)** — Local CSV / JSON File-Linked Charts
- [ ] **B-10 (`#59` · S · Med-High)** — Declarative Fragment Reveal Effects (`fade-up`, `scale`, `highlight`)
- [ ] **B-11 (`#45` · S · Med-High)** — Bundled Offline SVG `<Icon>` Component
- [ ] **B-12 (`#63` · XS–S · Medium)** — Auto-Advance Timings & Kiosk Loop Mode
- [ ] **B-13 (`#37` · S · Medium)** — RTL & BiDi (`dir="rtl|auto"`) Slide Support
- [ ] **B-14 (`#17` · S–M · High)** — Interactive `<SlideZoom>` / `<SectionZoom>` Cards
- [ ] **B-15 (`#62` · M · High)** — Shared-Element Morph Transition (`document.startViewTransition`)
- [ ] **B-16 (`#79` · S–M · Med-High)** — Slide Review & Live Comment Pins (`:::comment`)
- [ ] **B-17 (`#54` · S–M · Medium)** — Scoped Local Audio (`<Audio src="assets/..." />`)
- [ ] **B-18 (`#9` · M · Med-High)** — Reuse / Import Slides from Local `.mdx` Decks
- [ ] **B-19 (`#80` · M · Med-High)** — Visual Slide-by-Slide Diff (Draft vs. Disk / `git HEAD`)
- [ ] **B-20 (`#53` · M · High)** — Scoped Local Video (`<Video src="assets/..." />` + PDF Poster Fallback)
- [ ] **B-21 (`#8` · M · Medium)** — Passphrase-Encrypted Offline HTML Export (`AES-GCM`)
- [ ] **B-22 (`#74` · M–L · Med-High)** — Rehearse Timings & Local `.webm` Slide-Show Recording
- [ ] **B-23 (`#87` · M–L · Medium)** — Automated Export to Video (`.webm`/`.mp4`) or Animated `GIF`
- [ ] **B-24 (`#57` · L · High)** — Permissioned Sandboxed React / JS Interactive Islands
