# PowerPoint Feature Parity & Prioritized Roadmap for `slides`

- **Date**: 2026-12-24
- **Status**: Implemented — Reachable Parity Ceiling Achieved (`66 / 88` Full + `3 / 88` Bounded = `69 / 88` Implemented; `19 / 88` Intentionally Excluded)
- **Implementation Tracker**: [2026-12-24_slides_implementation-todo.md](2026-12-24_slides_implementation-todo.md) (`17 / 17` Track A + `24 / 24` Track B complete)
- **Codebase Audited**: `code/src/`, `code/STATUS.md`, `code/ASSUMPTIONS.md`
- **Design Baseline**: [Discovery](2026-09-21_slides_discovery.md) · [Technical Design](2026-09-22_slides_technical-design.md) · [PRD](../prds/2026-09-26_slides_prd.md)

---

## 1. Context & Architectural Framing

`slides` is a **local-first, document-driven technical presentation tool** built with Bun, Astro, TypeScript, Apache ECharts, KaTeX, Mermaid, Highlight.js, and Playwright Chromium. Unlike Microsoft PowerPoint—which uses a binary Office Open XML (`.pptx`) coordinate canvas coupled to Microsoft 365 cloud services—`slides` treats **plain-text declarative Markdown/MDX (`.md`/`.mdx`) on disk** as the single source of truth, serves authoring strictly on `127.0.0.1`, and streams read-only live sessions over local networks without cloud accounts or telemetry.

Evaluating `slides` against Microsoft PowerPoint therefore answers two distinct questions:
1. **Current Coverage**: Out of everything PowerPoint does, how much does `slides` already cover today?
2. **Achievable Ceiling & ROI Order**: Which partial or missing PowerPoint capabilities fit naturally into `slides`'s plain-text, offline-first architecture (ordered from **least effort + highest benefit**), and which ones are deliberately excluded by design?

---

## 2. Executive Scorecard

Across **88 standard PowerPoint capabilities** grouped into 10 functional domains:

- **Baseline Before Roadmap (`✅` + `🟡`)**: `28 / 88 (31.8%)` full + `17 / 88 (19.3%)` partial (`45 / 88` covered; `43 / 88` missing).
- **Post-Roadmap Implemented State (`A-01`..`A-17` + `B-01`..`B-24` Complete)**:
  - **Fully Implemented (`✅`)**: **`66 / 88 (75.0%)`** (`28` baseline + `14` Track A completions + `24` Track B new capabilities)
  - **Bounded Local Enhancements (`🟡`)**: **`3 / 88 (3.4%)`** (`A-15` inline formatting, `A-16` preview wording edits, `A-17` offline LAN QR share)
  - **Total Implemented (`✅` + `🟡`)**: **`69 / 88 (78.4%)`** — **`100%` of all `69` architecturally compatible capabilities** (`0` implementable backlog items remaining)
  - **Intentionally Excluded (`❌`)**: **`19 / 88 (21.6%)`** (conflict with plain-text Markdown, single-owner `127.0.0.1` privacy, or zero-cloud Non-Goals)

### Domain Summary: Current vs. Reachable State

| # | Functional Domain | Total | Current ✅ | Current 🟡 | Current ❌ | Reachable ✅ | Bounded 🟡 | Excluded ❌ |
|---:|---|---:|---:|---:|---:|---:|---:|---:|
| 1 | File, Library & Storage | 9 | 2 | 3 | 4 | 7 | 0 | 2 |
| 2 | Slide Structure, Views & Organization | 9 | 4 | 1 | 4 | 7 | 0 | 2 |
| 3 | Master Slides, Themes & Layouts | 9 | 3 | 4 | 2 | 7 | 0 | 2 |
| 4 | Text, Typography & Technical Authoring | 11 | 3 | 4 | 4 | 8 | 2 | 1 |
| 5 | Shapes, Diagrams, SmartArt, Tables & Charts | 11 | 3 | 1 | 7 | 7 | 0 | 4 |
| 6 | Media, Assets & Capture | 8 | 1 | 0 | 7 | 4 | 0 | 4 |
| 7 | Animations, Builds & Slide Transitions | 6 | 1 | 0 | 5 | 5 | 0 | 1 |
| 8 | Slide Show, Presenter View & Live Delivery | 11 | 6 | 3 | 2 | 10 | 1 | 0 |
| 9 | Review, Linting, Accessibility & Collaboration | 7 | 2 | 1 | 4 | 5 | 0 | 2 |
| 10 | Export, Print & Packaging | 7 | 3 | 0 | 4 | 6 | 0 | 1 |
| **Total** | | **88** | **28** | **17** | **43** | **66** | **3** | **19** |

### Capabilities Where `slides` Already Exceeds PowerPoint

1. **Plain-text Git-native source**: Decks are human-readable `.md`/`.mdx` files that work cleanly with `git diff`, PR code review, and external editors.
2. **Arbitrary-depth recursive slide trees**: `::slide{id="..." parent="..."}` supports nested drill-down hierarchies with canonical `Next`/`Previous` and `Up`/`Down`/`Left`/`Right`/`Parent` traversal rather than flat linear decks.
3. **First-class code & terminal blocks**: Built-in `highlight.js` syntax highlighting, filename headers, language badges, `showLineNumbers`, `{2,4-5}` line-range callouts, and `$ ` `terminal` command/output blocks.
4. **Declarative diagrams & routed architecture flows**: Safe Mermaid diagrams plus native `<Flow>` / `<Lane>` / `<Step>` swimlanes with auto-routed `<Arrow>` SVG connectors.
5. **CLI & CI Deck Linting**: `slides lint <deck.mdx>` validates syntax, chart schemas, Mermaid grammar, empty slides, missing image alt-text, broken/symlink assets, and prose density with deterministic CI exit codes (`0`, `1`, `2`, `3`).
6. **Zero-cloud LAN Broadcast**: Presenter hosts a read-only Server-Sent Events (SSE) listener directly on a chosen LAN interface—no Microsoft account or external internet tunnel required.
7. **Single-file airgapped HTML export**: Exports one self-contained `.html` file with base64-inlined images, vector SVG charts/diagrams, and an interactive Slide/Continuous toggle.
8. **Single-binary distribution**: `bun run build:bin` packages runtime, server, UI, and export player into one standalone executable (`slides.exe` / `slides`).

---

## 3. Complete 88-Feature Audit (PowerPoint vs. `slides`)

- **Current Status**: `✅` Fully Implemented (`28`) · `🟡` Partially Implemented (`17`) · `❌` Not Implemented (`43`)
- **Feasibility Verdict**: `Done` (`28`) · `Can Complete` (`14`) · `Bounded Partial` (`3`) · `Can Implement` (`24`) · `Cannot Implement` (`19`)

### 3.1 File, Library & Storage (`2 ✅ · 3 🟡 · 4 ❌`)

| # | PowerPoint Feature & Behavior | Status | `slides` Implementation & Evidence | Feasibility Verdict & Gap |
|---:|---|:---:|---|---|
| 1 | **Create / Open / Save Local Decks** — Create blank files, open from disk, save atomically, auto-recover drafts. | ✅ | Creates `.md`/`.mdx` in `~/Presentations`, opens external absolute paths, performs atomic disk writes + autosave (`library.ts`, `host.ts`). | **Done** |
| 2 | **Recent / Deck Library Catalog** — Visual home screen with search, pinned/recent list, thumbnails, and broken-link relinking. | 🟡 | Persists catalog in `~/.slides/.slides-library.json`, relinks moved files keeping identity, hides entries without deleting (`library.ts`). | **Can Complete** *(Partial #7)* — Add library search & Slide-1 cover thumbnails (`US-007`). |
| 3 | **External-Edit Conflict Resolution** — Detect concurrent file edits and let author resolve without silent data loss. | ✅ | Detects disk revision mismatches (`HTTP 409`) and opens a side-by-side *Disk vs. Draft* comparison dialog (`index.astro`, `client.ts`). | **Done** |
| 4 | **Starter Templates & Sample Gallery** — Pick `.potx` design templates on creation or insert prebuilt layout slides. | 🟡 | Ships editable *Feature Tour* & *LeakMon Showcase* decks + 21 read-only layout/content samples in Master settings (`master-samples.ts`). | **Can Complete** *(Partial #8)* — Add `~/.slides/templates/*.mdx` picker + 1-click sample insert. |
| 5 | **Document Properties / Metadata** — Store title, author, subject, tags, company, and creation date in file info. | 🟡 | Supports YAML frontmatter (`title`, `formatVersion`, `master`) and 6 slide header/footer metadata slots (`deck.ts`). | **Can Complete** *(Partial #4)* — Add `author`, `date`, `description`, `tags` frontmatter. |
| 6 | **Native `.pptx` / `.ppt` / `.potx` / `.odp` Support** — Open, edit, and save OOXML and OpenDocument slide binaries natively. | ❌ | Not implemented; uses plain-text `.md`/`.mdx` only. | **Cannot Implement** *(Excluded #1)* — Explicit `PRD §2` Non-Goal; OOXML XY geometry cannot round-trip cleanly with Markdown. |
| 7 | **Cloud Sync, OneDrive AutoSave & Version History** — Continuous cloud persistence and hosted version rollback. | ❌ | Not implemented. | **Cannot Implement** *(Excluded #12)* — Explicit `PRD §2` Non-Goal; local files + Git replace cloud storage. |
| 8 | **Password Protection, IRM & Digital Signatures** — Encrypt presentations with a password or enterprise Rights Management. | ❌ | Not implemented. | **Can Implement** *(Missing #21)* — Offline WebCrypto `AES-GCM` password-locked HTML export *(cloud AD IRM excluded)*. |
| 9 | **Compare / Merge Decks & Reuse Slides** — Browse another presentation and import selected slides into the current deck. | ❌ | Not implemented. | **Can Implement** *(Missing #18)* — Parse external local `.mdx` via `compileDeck()` and import selected `::slide` blocks + `assets/`. |

### 3.2 Slide Structure, Views & Organization (`4 ✅ · 1 🟡 · 4 ❌`)

| # | PowerPoint Feature & Behavior | Status | `slides` Implementation & Evidence | Feasibility Verdict & Gap |
|---:|---|:---:|---|---|
| 10 | **Normal / Outline / Split / Reading Views** — Switch between canvas editing, outline text, and clean reading/preview modes. | ✅ | Switches between `Source`, keyboard/drag-resizable `Split` (`Ctrl+\`), and `Preview`, plus collapsible `Outline` (`Ctrl+B`) (`index.astro`, `client.ts`). | **Done** |
| 11 | **Slide Outline & Slide Lifecycle** — Add, duplicate, delete, reorder, and hide/skip slides directly from the sidebar. | 🟡 | Renders hierarchical outline, inserts root/child slides, and auto-propagates `::slide` ID renames across `parent` & `layouts` (`source-edit.ts`). | **Can Complete** *(Partial #5)* — Add UI Duplicate, Delete, Move/Drag-Reorder, and `hidden="true"` skip toggle. |
| 12 | **Slide Sections** — Group contiguous slides into named, collapsible sections in sidebar and sorter. | ✅ | Contiguous `section="..."` groups collapse in both outline and preview, with auto-categorization when omitted (`deck.ts`, `client.ts`). | **Done** |
| 13 | **Custom Slide Shows / Branched Navigation** — Present tailored subsets or branch into deep-dive sub-decks and return. | ✅ | Arbitrary-depth `parent="..."` recursive slide tree with canonical walk order + `Up`/`Down`/`Left`/`Right`/`Parent` controls (`deck.ts`, `session.ts`). | **Done** *(exceeds PowerPoint)* |
| 14 | **Speaker Notes** — Private per-slide notes visible to presenter and hidden from audience projection. | ✅ | `:::notes` per slide shown only in `#speaker-notes`; stripped from stage, audience stream, and public exports (`presentation-model.ts`). | **Done** |
| 15 | **2D Slide Sorter View** — Multi-column thumbnail grid for scanning flow and dragging slides to reorder. | ❌ | Preview currently renders as a vertical 1-column stack (`styles.css`). | **Can Implement** *(Missing #4)* — Multi-column CSS Grid toggle on `#preview` + HTML5 drag-reorder. |
| 16 | **Notes Master & Handout Master** — Dedicated WYSIWYG master canvases for styling printed speaker notes and handouts. | ❌ | Not implemented. | **Cannot Implement** *(Excluded #16)* — Redundant once CSS print handout layouts (`#85`) exist. |
| 17 | **Interactive Zoom (Summary / Slide / Section Zoom)** — Live clickable slide thumbnails on a hub slide that zoom in and return. | ❌ | Not implemented. | **Can Implement** *(Missing #14)* — Declarative `<SlideZoom>` / `<SectionZoom>` cards backed by `parent` tree nav. |
| 18 | **Rulers, Gridlines, Snap-to-Grid & Smart Guides** — Pixel/inch rulers and dynamic alignment lines when dragging objects. | ❌ | Not implemented. | **Cannot Implement** *(Excluded #3)* — Inapplicable to responsive CSS Grid layouts (`PRD §2` Non-Goal). |

### 3.3 Master Slides, Themes & Layouts (`3 ✅ · 4 🟡 · 2 ❌`)

| # | PowerPoint Feature & Behavior | Status | `slides` Implementation & Evidence | Feasibility Verdict & Gap |
|---:|---|:---:|---|---|
| 19 | **Slide Master** — Global control over colors, heading/body/code typography, alignment, margins, padding, and defaults. | ✅ | `slides.master` configures `surface`/`text`/`accent`/`muted` hex colors, 3 font roles & sizes (`12–120`), alignment, and `0–20%` insets (`deck.ts`, `source-edit.ts`). | **Done** |
| 20 | **Built-in Themes & Per-Slide Variants** — Curated color/typography themes with light/dark variants and per-slide overrides. | 🟡 | 4 themes (`signal`, `paper`, `midnight`, `forest`) + per-slide `theme="..."` override (`deck.ts`, `styles.css`). | **Can Complete** *(Partial #3)* — Expand to 14 themes + light/dark variants (`PRD REQ-006`). |
| 21 | **Predefined Slide Layouts & Content Placeholders** — Title, 2-column, 3-column, comparison, picture+caption, and blank layouts. | ✅ | 8 layouts (`title-content`, `two-columns`, `three-columns`, `picture-text`, `blank`, `title-image-left`, `title-image-right`, `image-full`) + `:::slot` + `<Split>` (`slide-options.ts`). | **Done** |
| 22 | **Slide Backgrounds** — Solid, gradient, pattern, texture, and full-bleed background images with transparency/scrim. | 🟡 | Supports `solid`, `gradient`, `band`, ambient `backdrop: drift`, and `image-full` slides (`deck.ts`). | **Can Complete** *(Partial #9)* — Add `backgroundImage="assets/..."` + scrim opacity + SVG patterns on any layout. |
| 23 | **Headers, Footers, Slide Numbers & Logos** — Configurable corner/edge metadata with per-slide show/hide overrides. | ✅ | 6 slots (`Top/Bottom × Left/Center/Right`) × (`slideNumber`, `deckTitle`, `slideTitle`, `footer`, `logo`, `none`) + per-slide overrides (`slide-options.ts`). | **Done** |
| 24 | **Slide Size & Aspect Ratio Selection** — Widescreen `16:9`, Standard `4:3`, `16:10`, `A4`/`Letter`, and custom sizes. | 🟡 | Fixed `16:9` widescreen stage (`1280×720` export) (`export.ts`, `styles.css`). | **Can Complete** *(Partial #6)* — Add configurable `aspectRatio` across `.stage`, `#ink`, and `@page`. |
| 25 | **Custom Fonts & Font Embedding** — Pick installed fonts and embed font binaries inside the file for other machines. | 🟡 | Chromium Local Font Access API picker populates installed fonts for heading/body/code (`font-family.ts`). | **Can Complete** *(Partial #11)* — Bundle `assets/fonts/*.woff2` via `@font-face` in live host & base64 exports. |
| 26 | **Visual Master Placeholder Builder** — Drag-and-drop custom placeholder rectangles onto Slide Master layouts. | ❌ | Not implemented. | **Cannot Implement** *(Excluded #4)* — Layouts are responsive CSS templates, not freeform boxes (`PRD §2`). |
| 27 | **AI Design Ideas / Copilot** — Cloud service suggesting automatic visual layouts and stock imagery as you type. | ❌ | Not implemented. | **Cannot Implement** *(Excluded #13)* — Violates offline / zero-external-telemetry rule (`PRD §2`). |

### 3.4 Text, Typography & Technical Authoring (`3 ✅ · 4 🟡 · 4 ❌`)

| # | PowerPoint Feature & Behavior | Status | `slides` Implementation & Evidence | Feasibility Verdict & Gap |
|---:|---|:---:|---|---|
| 28 | **Direct On-Slide WYSIWYG Text Editing** — Click any text on the slide canvas to edit formatting and structure in place. | 🟡 | Plain-text paragraphs are editable directly in Preview and write back to `.mdx` lines (`source-edit.ts`, `client.ts`). | **Bounded Partial** — Headings/bullets can be added, but full canvas WYSIWYG for rich blocks is a `PRD §4 Won't Have`. |
| 29 | **Rich Inline Text Formatting & WordArt** — Bold, italic, underline, strikethrough, sub/superscript, colors, and 3D WordArt. | 🟡 | Markdown bold/italic/code/quotes + `<Mark note="...">`, `<Status>`, `<Badge>`, `eyebrow`, `subtitle`, `hideTitle` (`render.ts`). | **Bounded Partial** — `~~strike~~` & `sup`/`sub` fit Markdown, but WordArt 3D bevels/warps are excluded. |
| 30 | **Bulleted & Numbered Lists** — Multi-level nested bulleted and numbered lists with custom step markers. | ✅ | Multi-level Markdown lists + styled numbered `<Steps>` / `<StepItem>` blocks (`render.ts`). | **Done** |
| 31 | **Equations & Math Typesetting** — Inline and display mathematical formulas (LaTeX / Cambria Math). | ✅ | Offline KaTeX inline `$...$` and display `$$...$$` math (`render.ts`). | **Done** |
| 32 | **Syntax-Highlighted Code & Terminal Blocks** — Formatted source code with line numbers and callout highlights. | ✅ | `highlight.js` syntax highlighting, filename bar, language badge, `showLineNumbers`, `{2,4-5}` line highlights, and `$ ` `terminal` blocks (`render.ts`). | **Done** *(exceeds PowerPoint)* |
| 33 | **Undo / Redo** — Multi-step `Ctrl+Z` / `Ctrl+Y` history across all editing and drawing operations. | 🟡 | Presenter ink undo (`Ctrl+Z`) + native browser `<textarea>` undo in source pane (`client.ts`). | **Can Complete** *(Partial #10)* — Add unified undo/redo stack across UI actions + ink redo & stroke eraser. |
| 34 | **Hyperlinks & Action Buttons** — External web links and internal click-to-jump slide navigation links. | 🟡 | `<Panel href="..." link="...">` renders header links (`render.ts`); general Markdown links & `#slide-id` jumps unwired. | **Can Complete** *(Partial #2)* — Enable safe `[text](https://...)` + internal `[Jump](#slide-id)` links. |
| 35 | **Find & Replace, Spellcheck & Proofing** — Deck-wide search/replace, inline spellcheck wavy underlines, and AutoCorrect. | ❌ | Source `<textarea>` sets `spellcheck="false"`; relies on browser `Ctrl+F` (`index.astro`). | **Can Implement** *(Missing #7)* — Search/replace bar with slide jump + opt-in `spellcheck` toggle. |
| 36 | **Clipboard Paste Special & Format Painter** — Paste as EMF/WMF/OLE picture and copy visual styling brush between boxes. | ❌ | Not implemented. | **Cannot Implement** *(Excluded #5)* — Canvas clipboard paradigm; inapplicable to Markdown source. |
| 37 | **Vertical / Rotated Text & RTL Controls** — Right-to-left paragraph flow (`RTL`) and arbitrary-angle text rotation. | ❌ | Not implemented. | **Can Implement** *(Missing #13)* — `dir="rtl\|auto"` BiDi support *(freeform rotated text boxes excluded)*. |
| 38 | **Line Spacing, Paragraph Gap & Kerning Controls** — Fine-tune line height, paragraph spacing, and character tracking. | ❌ | Fixed in theme CSS (`styles.css`). | **Can Implement** *(Missing #3)* — Expose `lineHeight`, `paragraphGap`, and `letterSpacing` tokens. |

### 3.5 Shapes, Diagrams, SmartArt, Tables & Charts (`3 ✅ · 1 🟡 · 7 ❌`)

| # | PowerPoint Feature & Behavior | Status | `slides` Implementation & Evidence | Feasibility Verdict & Gap |
|---:|---|:---:|---|---|
| 39 | **SmartArt Structured Visual Blocks** — Cards, callouts, KPI banners, comparison panels, and badge lists. | ✅ | `<Cards>`/`<Card>` (7 tones), `<Callout>`, `<Stat>`, `<Banner>`, `<Box>`, `<Panels>`/`<Panel>`, `<BadgeList>`/`<BadgeRow>` (`render.ts`). | **Done** |
| 40 | **Process Flows, Swimlanes & Routed Connectors** — Multi-lane process diagrams with elbow/straight arrows + UML/ER diagrams. | ✅ | `<Flow>`, `<Lane>`, `<Step>`, auto-routed `<Arrow style="solid\|dashed" />`, plus safe Mermaid (`flowchart`, `sequence`, `class`, `state`, `erDiagram`) (`render.ts`, `fence-validation.ts`). | **Done** *(exceeds PowerPoint)* |
| 41 | **Tables** — Structured data grids with header styling, alignment, merged cells, and cell shading. | 🟡 | Styled Markdown tables with bold headers and alternating rows (`render.ts`, `styles.css`). | **Can Complete** *(Partial #12)* — Add column alignment, spans, compact/bordered tones, and ` ```table ` CSV fences. |
| 42 | **Core Charts** — Line, Bar, Area, Scatter, Pie, and Donut charts with labels, reference lines, and annotations. | ✅ | Apache ECharts `line`, `bar`, `area`, `scatter`, `pie`, `donut` + `lines`, `zones`, routed `annotations`, and hidden accessible `<table>` (`fence-validation.ts`). | **Done** |
| 43 | **Freeform Vector Shapes & Boolean Merge Shapes** — Draw rectangles/ovals/Bezier curves and Union/Subtract/Intersect geometry. | ❌ | Not implemented. | **Cannot Implement** *(Excluded #6)* — Explicit `PRD §2` Non-Goal; embed `.svg` files in `assets/` instead. |
| 44 | **Object Arrange (Z-Order, Group, Align, Rotate)** — Bring to Front/Send to Back, group, distribute, and flip canvas shapes. | ❌ | Not implemented. | **Cannot Implement** *(Excluded #7)* — Freeform XY canvas tool (`PRD §2` Non-Goal). |
| 45 | **Built-in Icons, Stickers & 3D Models (`GLB`)** — Searchable vector icon picker and rotatable 3D model stage. | ❌ | Not implemented. | **Can Implement** *(Missing #11)* — Bundled offline SVG `<Icon>` pack *(3D `GLB` models excluded)*. |
| 46 | **Advanced Charts** — Stacked/100% Bar, Dual-Axis Combo, Waterfall, Funnel, Histogram, Boxplot, Heatmap, Radar, Treemap. | ❌ | Restricted by `fence-validation.ts` allowlist to 6 core types. | **Can Implement** *(Missing #8)* — `echarts@6.1.0` already includes all of these natively (`REQ-017`). |
| 47 | **External CSV / Excel-Linked Charts** — Bind chart series to external data files rather than pasting numbers inline. | ❌ | Restricted to inline JSON (`≤4` series, `≤120` points) (`fence-validation.ts`). | **Can Implement** *(Missing #9)* — Load `assets/*.csv` & `*.json` via scoped `readDeckAsset` *(Excel OLE excluded)*. |
| 48 | **Selection Pane (Layer Visibility & Lock)** — Tree of overlapping canvas shapes with eye/lock toggles. | ❌ | Not implemented. | **Cannot Implement** *(Excluded #8)* — Freeform XY canvas layer tool. |
| 49 | **Eyedropper & 3D Shape Format Effects** — Sample screen pixels and apply bevels, reflections, soft edges, and glows. | ❌ | Not implemented. | **Cannot Implement** *(Excluded #9)* — Freeform WYSIWYG styling bloat. |

### 3.6 Media, Assets & Capture (`1 ✅ · 0 🟡 · 7 ❌`)

| # | PowerPoint Feature & Behavior | Status | `slides` Implementation & Evidence | Feasibility Verdict & Gap |
|---:|---|:---:|---|---|
| 50 | **Local Raster & Vector Images** — Insert `PNG`, `JPG`, `WebP`, `GIF`, and `SVG` graphics with alt-text and framing. | ✅ | Serves `png`, `jpg`, `jpeg`, `webp`, `gif`, `svg` from `<deck>/assets/` or `<library>/assets/`, snapshotted (`≤30 MB`), blocking symlinks & remote URLs (`sample-image.ts`). | **Done** |
| 51 | **Image Editing (Background Removal, Filters, Crop UI)** — Destructive/non-destructive photo background cutout and color filters. | ❌ | Layout-level CSS `object-fit` framing only. | **Cannot Implement** *(Excluded #10)* — Out-of-scope raster photo editor. |
| 52 | **Online Stock Images / Web Picture Search** — Search and insert royalty-free web photography inside the editor. | ❌ | Remote image URLs intentionally rejected (`render.ts`). | **Cannot Implement** *(Excluded #14)* — Violates offline / zero-external-network guarantee (`PRD §2`). |
| 53 | **Embedded Video Playback, Trim & Captions** — Play local video clips on slides with poster frames and `.vtt` subtitles. | ❌ | Not implemented. | **Can Implement** *(Missing #20)* — `<Video src="assets/..." />` with HTTP Range streaming + PDF poster fallback. |
| 54 | **Embedded Audio & Slide Voiceover** — Play local audio clips or narrated voiceovers triggered per slide. | ❌ | Not implemented. | **Can Implement** *(Missing #17)* — `<Audio src="assets/..." />` via tokenized `session.ts` asset route. |
| 55 | **OS Screen Recording & Window Screenshot Clipper** — Minimize app, drag-capture another desktop window, and paste clip. | ❌ | Not implemented. | **Cannot Implement** *(Excluded #17)* — Requires native OS capture hooks outside a local web host. |
| 56 | **Cameo (Live Camera Feed Inside Slide)** — Embed live presenter webcam feed as a styled shape inside slide layouts. | ❌ | Not implemented. | **Cannot Implement** *(Excluded #18)* — Requires LAN video relay & camera permissions outside technical deck scope. |
| 57 | **OLE / Live Web (`iframe`) / Interactive Code** — Run live interactive widgets or embedded applications inside a slide. | ❌ | JSX/imports/expressions currently rejected (`deck.ts`, `STATUS.md`). | **Can Implement** *(Missing #24)* — Sandboxed permissioned React/JS islands (`REQ-005`, currently deferred; Windows OLE excluded). |

### 3.7 Animations, Builds & Slide Transitions (`1 ✅ · 0 🟡 · 5 ❌`)

| # | PowerPoint Feature & Behavior | Status | `slides` Implementation & Evidence | Feasibility Verdict & Gap |
|---:|---|:---:|---|---|
| 58 | **Step-by-Step On-Click Builds (Reveals)** — Progressively disclose bullets, code, or diagrams step-by-step on click. | ✅ | `:::reveal{step="N"}` advances deterministically across presenter, audience, and `steps`-mode exports (`deck.ts`, `session.ts`, `export.ts`). | **Done** |
| 59 | **Entrance / Emphasis / Exit Object Animations** — Fade, fly, zoom, or pulse elements as each build step triggers. | ❌ | Reveals appear instantaneously. | **Can Implement** *(Missing #10)* — Declarative `:::reveal{step="1" effect="fade-up\|scale\|highlight"}` presets. |
| 60 | **Animation Timeline Pane, Motion Paths & Triggers** — Visual keyframe timeline, Bezier motion paths, and click-target triggers. | ❌ | Not implemented. | **Cannot Implement** *(Excluded #11)* — Keyframe timeline editor conflicts with declarative Markdown authoring. |
| 61 | **Slide Transitions** — Visual transitions (`Fade`, `Push`, `Wipe`, `Cut`) between slides. | ❌ | Instant slide swap (`stage-view.ts`). | **Can Implement** *(Missing #1)* — CSS / View Transition presets on `master` & `::slide` (`PRD REQ-006`). |
| 62 | **Morph Transition** — Smoothly interpolate position, size, and style of matching elements across consecutive slides. | ❌ | Not implemented. | **Can Implement** *(Missing #15)* — Native Chromium `document.startViewTransition()` keyed on element `id`s. |
| 63 | **Auto-Advance Timings & Kiosk Loop** — Advance slides automatically after `N` seconds and loop continuously. | ❌ | Manual advance only. | **Can Implement** *(Missing #12)* — Per-slide `duration` + `loop` toggle in presenter & `export-player.ts`. |

### 3.8 Slide Show, Presenter View & Live Delivery (`6 ✅ · 3 🟡 · 2 ❌`)

| # | PowerPoint Feature & Behavior | Status | `slides` Implementation & Evidence | Feasibility Verdict & Gap |
|---:|---|:---:|---|---|
| 64 | **Frozen Presenter View + Local Audience Window** — Private dual-screen console synced to a clean public stage window. | ✅ | Presenter console + `/audience` window run on an immutable saved snapshot so draft edits never mutate a live talk (`session.ts`). | **Done** *(safer than PowerPoint)* |
| 65 | **Next-Slide / Next-Reveal Preview ("Up Next")** — Live preview of the upcoming build step or next slide in Presenter View. | ✅ | Live 16:9 stage preview (`#up-next`) in `#presenter-side` (`index.astro`, `client.ts`). | **Done** |
| 66 | **Elapsed Presentation Timer & Clock** — Track elapsed talk time with pause/reset controls and current wall-clock time. | 🟡 | Live `MM:SS` counter (`#timer`) starts automatically (`client.ts`). | **Can Complete** *(Partial #1)* — Add Pause/Resume, Reset, target-duration pace color, and wall clock. |
| 67 | **Slide Jump List & Keyboard Shortcuts** — Jump directly to any slide by title/number and navigate via hotkeys. | ✅ | `#jump` dropdown, linear (`Space`/`PgDn`/`PgUp`) + tree (`Arrows`) keys, and `#shortcuts-dialog` (`index.astro`, `client.ts`). | **Done** |
| 68 | **Live Laser Pointer** — Point on the slide in real time visible to local and remote audience screens. | ✅ | Streams normalized pointer coordinates over SSE to local and LAN audience stages (`session.ts`, `stage-view.ts`). | **Done** |
| 69 | **Live Ink Annotations (Pen & Highlighter)** — Draw freehand strokes over live slides with color/thickness controls. | ✅ | Custom color, stroke width `2–16`, `Ctrl+Z` undo, and clear streamed live over SVG overlay (`render.ts`, `client.ts`). | **Done** |
| 70 | **Save / Keep Ink Annotations on Exit** — Prompt on ending a show to keep or export drawn ink marks. | 🟡 | Prompts to export annotated PDF/HTML before discarding session ink (`index.astro`, `export.ts`). | **Can Complete** *(Partial #13)* — Add optional reloadable `<deck>.annotations.json` sidecar (`REQ-009`). |
| 71 | **Blackout & Whiteboard Screen** — Blank the projector to black (`B`) or switch to a clean drawing board (`W`/`C`). | ✅ | `B` toggles blackout screen; `C` toggles blank whiteboard canvas (`session.ts`, `client.ts`). | **Done** |
| 72 | **Live Audience Broadcast (`Present Live`)** — Let audience members follow slides live in their own browsers. | 🟡 | Starts isolated read-only LAN HTTP + SSE server with `/state` polling fallback and viewer presence avatars (`session.ts`). | **Bounded Partial** — LAN QR code + reactions fit (`S`), but public-internet cloud relay is a `PRD §2` Non-Goal. |
| 73 | **Slide Show Magnifier / Pan-Zoom** — Zoom into a region of the active slide and pan around for the audience. | ❌ | Not implemented. | **Can Implement** *(Missing #5)* — Stream `{ zoom, panX, panY }` via `session.ts` SSE. |
| 74 | **Live Subtitles, Rehearse Timings, Video Recording & Speaker Coach** — Practice pacing, record talk video, and get AI pacing feedback. | ❌ | Not implemented. | **Can Implement** *(Missing #22)* — Per-slide split timings + local `MediaRecorder` `.webm` *(cloud AI Coach excluded)*. |

### 3.9 Review, Linting, Accessibility & Collaboration (`2 ✅ · 1 🟡 · 4 ❌`)

| # | PowerPoint Feature & Behavior | Status | `slides` Implementation & Evidence | Feasibility Verdict & Gap |
|---:|---|:---:|---|---|
| 75 | **Accessibility & Deck Quality Checker** — Scan deck for missing alt-text, empty placeholders, and readability issues. | ✅ | Live editor diagnostics + `slides lint` CLI checks syntax, chart/Mermaid schemas, empty slides, alt-text, broken/symlink assets, and prose density (`lint.ts`). | **Done** *(exceeds PowerPoint via CI exit codes)* |
| 76 | **Screen-Reader & Keyboard Accessibility** — Semantic reading order, keyboard navigation, high contrast, and chart tables. | 🟡 | ARIA landmarks, `aria-live`, keyboard splitter, and visually-hidden `<table>` data for charts (`index.astro`, `render.ts`). | **Can Complete** *(Partial #14)* — Add `@axe-core/playwright` WCAG 2.2 AA gate + `prefers-reduced-motion` (`REQ-013`). |
| 77 | **Inspect Document / Strip Private Data** — Remove hidden speaker notes, file paths, and private metadata before sharing. | ✅ | Audience projection and public exports strip speaker notes, auth tokens, and host filesystem paths (`deck.ts`, `export.ts`). | **Done** |
| 78 | **Real-Time Multi-User Co-Authoring** — Simultaneous cloud editing with live collaborator cursors. | ❌ | Single-owner loopback architecture (`host.ts`). | **Cannot Implement** *(Excluded #15)* — Explicit `PRD §2` Non-Goal. |
| 79 | **Review / Presenter Comments** — Attach review notes or live discussion pins to specific slides. | ❌ | Not implemented. | **Can Implement** *(Missing #16)* — Local/presenter `:::comment` pins (`PRD REQ-008`; cloud `@mentions` excluded). |
| 80 | **Visual Slide Diff / Track Changes** — Visually highlight added/modified slides between two revisions of a deck. | ❌ | Relies on text `git diff` of `.mdx`. | **Can Implement** *(Missing #19)* — Side-by-side rendered stage diff against disk / `git show HEAD`. |
| 81 | **Add-ins, VBA Macros & Office Scripts** — Third-party plugin store and embedded macro automation runtime. | ❌ | Not implemented. | **Cannot Implement** *(Excluded #19)* — Explicit `PRD §2` Non-Goal. |

### 3.10 Export, Print & Packaging (`3 ✅ · 0 🟡 · 4 ❌`)

| # | PowerPoint Feature & Behavior | Status | `slides` Implementation & Evidence | Feasibility Verdict & Gap |
|---:|---|:---:|---|---|
| 82 | **PDF Export** — High-fidelity vector PDF export with optional ink annotations and build-step expansion. | ✅ | 16:9 headless Chromium PDF (`final` or `steps` reveal modes, optional live ink, zero speaker-note leakage) (`export.ts`). | **Done** |
| 83 | **Self-Contained Offline HTML Export** — Portable interactive web bundle viewable in any browser without a server. | ✅ | Single airgapped `.html` with base64 assets, static SVG charts/Mermaid, and Slide/Continuous toggle (`export.ts`, `export-player.ts`). | **Done** *(exceeds modern PowerPoint)* |
| 84 | **Package Presentation for Portable Playback** — Self-contained runtime package playable without pre-installed tools. | ✅ | `bun run build:bin` compiles a single-file native executable with embedded UI/export assets (`scripts/build-binary.ts`). | **Done** |
| 85 | **Print / PDF Handouts & Notes Pages** — Multi-slide per page handouts (`2/3/4/6`-up with note lines) and Slide + Notes pages. | ❌ | Exports full-bleed 1-slide-per-page only (`export.ts`). | **Can Implement** *(Missing #6)* — Multi-slide grid & opt-in Slide + Notes print modes in `export.ts`. |
| 86 | **Export Slides as Individual Images (`PNG`/`JPG`/`SVG`)** — Render every slide or selected slide to standalone raster/vector images. | ❌ | Not implemented. | **Can Implement** *(Missing #2)* — Call `.screenshot()` per `.export-slide` in `export.ts` Playwright pipeline. |
| 87 | **Export Presentation to Video (`.webm`/`.mp4`) or `GIF`** — Render timed deck playback into a standalone video or animated GIF. | ❌ | Not implemented. | **Can Implement** *(Missing #23)* — Automated Playwright timed step-recording pipeline (`M–L`). |
| 88 | **Export Handouts to Word (`.docx`)** — Generate an editable Microsoft Word document of slides and notes. | ❌ | Not implemented. | **Cannot Implement** *(Excluded #2)* — Explicit `PRD §2` Non-Goal; source is already plain Markdown. |

---

## 4. Completing Partially Implemented Features (`14 / 17` Completable)

Ordered strictly from **Least Effort + Highest Benefit → Higher Effort**.

*Effort scale: `XS` (<0.5 day, <100 LOC) · `S` (0.5–1.5 days, ~100–200 LOC) · `M` (2–4 days, ~200–350 LOC) · `L` (5+ days, 500+ LOC).*

| Priority | Audit # | Partial Feature | Effort | Benefit | Concrete Completion Scope & Codebase Hook |
|---:|---:|---|:---:|:---:|---|
| **1** | #66 | **Presenter Timer Controls** | `XS` | High | Add Pause/Resume, Reset, optional target-duration pace color (`green → amber → red`), and local wall-clock toggle beside `#timer` in `index.astro` and `client.ts`. |
| **2** | #34 | **Hyperlinks & Internal Slide-Jump Links** | `XS` | High | Enable safe Markdown links `[label](https://...)` (`target="_blank" rel="noopener noreferrer"`) and internal `[Jump](#slide-id)` actions in `render.ts` and `client.ts`. |
| **3** | #20 | **Full Theme Catalog (4 → 14 Themes)** | `XS–S` | High | Expand CSS custom-property palettes in `styles.css` and `themes` in `deck.ts` from 4 to the 14 curated themes (with light/dark balance) specified in PRD `REQ-006`. |
| **4** | #5 | **Document Properties / Frontmatter Metadata** | `XS` | Med-High | Validate optional `author`, `date`, `description`, and `tags` under `slides:` in `deck.ts`; emit `<meta>` tags in `export.ts` and show subtitle metadata on library cards. |
| **5** | #11 | **Outline Slide Lifecycle (Duplicate, Delete, Reorder, Hide)** | `S` | **Very High** | Use `slideRanges` in `source-edit.ts` to add 1-click Duplicate, Delete, Move Up/Down / Drag-Reorder, and `hidden="true"` (skip slide in presenter/audience while keeping in source). |
| **6** | #24 | **Configurable Slide Aspect Ratios** | `S` | High | Add `slides.master.aspectRatio` (`16:9`, `16:10`, `4:3`, `A4`, `Letter`, or custom `W:H`) driving `.stage` CSS aspect-ratio, `#ink` SVG `viewBox`, and `export.ts` `@page { size }`. |
| **7** | #2 | **Library Search & Static Slide-1 Cover Thumbnails** | `S` | High | Add instant title/tag filter input on `#library-page` and render a cached static HTML/SVG thumbnail of Slide 1 via `render.ts` with zero code/network execution (closes `US-007`). |
| **8** | #4 | **Starter & User `.mdx` Templates + Sample Insert** | `S` | High | Support `~/.slides/templates/*.mdx` template selection when creating a deck and add an *"Insert as new slide"* action to the 21 `master-samples.ts` previews. |
| **9** | #22 | **Per-Slide & Master Image/Pattern Backgrounds** | `S` | Med-High | Allow `backgroundImage="assets/..."`, `backgroundScrim="0.4"`, and subtle SVG geometric patterns on `slides.master` and `::slide` without forcing the `image-full` layout. |
| **10** | #33 | **Unified Editor Undo/Redo + Ink Eraser** | `S–M` | High | Maintain a bounded source-snapshot undo/redo stack across UI dropdown/outline mutations (`source-edit.ts`) and add `Ctrl+Y` ink redo + click-to-erase stroke in `renderInk`. |
| **11** | #25 | **Bundled Local Font Embedding (`woff2`)** | `M` | High | Allow referencing `assets/fonts/*.woff2` in `slides.master`, serving them over loopback/LAN and base64-inlining `@font-face` in `export.ts` for identical cross-device typography. |
| **12** | #41 | **Rich Presentation Tables** | `M` | High | Support GFM column alignment (`:---:`), compact/bordered/accent table attributes, row/column span helpers, and ` ```table ` inline CSV rendering in `render.ts`. |
| **13** | #70 | **Persistent Session Annotations Sidecar** | `M` | Med-High | Optionally save/reload per-slide, per-step ink strokes in a `<deck>.annotations.json` sidecar across talks in addition to transactional PDF/HTML export (closes `REQ-009`). |
| **14** | #76 | **Verified WCAG 2.2 AA Accessibility** | `M` | High | Add `@axe-core/playwright` E2E checks, enforce `prefers-reduced-motion`, add keyboard focus traversal on chart data points, and verify contrast across all themes (`REQ-013`). |

*(The remaining `3 / 17` partial features—`#28` Preview WYSIWYG, `#29` Inline Styling/WordArt, and `#72` Cloud Broadcast—have intentional architectural ceilings detailed in **Section 6.2**.)*

---

## 5. Implementing Currently Missing Features (`24 / 43` Implementable)

Ordered strictly from **Least Effort + Highest Benefit → Higher Effort**.

| Priority | Audit # | Missing Feature | Effort | Benefit | Implementation Path in Current Stack |
|---:|---:|---|:---:|:---:|---|
| **1** | #61 | **Slide Transition Presets (`fade`, `slide`, `push`, `cut`)** | `XS` | **Very High** | Implement CSS / View Transitions in `stage-view.ts` controlled by `slides.master.transition` and per-slide `transition` (closes PRD `REQ-006`; zero dependencies). |
| **2** | #86 | **Export Slides as `PNG` / `JPG` / `SVG` Images** | `XS–S` | **Very High** | Reuse `export.ts` headless `playwright-core` pipeline—call `.screenshot()` on each `.export-slide` frame and bundle into a folder/archive for docs, PRs, and chat. |
| **3** | #38 | **Typography Spacing Controls (`lineHeight`, `paragraphGap`, `letterSpacing`)** | `XS` | Med-High | Expose validated numeric tokens on `slides.master` and `::slide` (`deck.ts`) mapped directly to `.stage` CSS variables (`styles.css`). |
| **4** | #15 | **2D Slide Sorter Thumbnail Grid + Drag-Reorder** | `S` | **Very High** | Add a *Grid* toggle on `#preview` (`repeat(auto-fill, minmax(260px, 1fr))`) with click-to-jump and HTML5 drag-and-drop wired to `source-edit.ts`. |
| **5** | #73 | **Live Slide Show Magnifier / Pan-Zoom** | `S` | High | Add presenter zoom shortcut (`Z` + wheel/drag) broadcasting `{ zoom, panX, panY }` via `session.ts` SSE to zoom dense architecture diagrams and code live on audience screens. |
| **6** | #85 | **PDF Handouts (`2/3/4/6`-up) & Printable Notes Pages** | `S` | High | Extend `export.ts` `@media print` templates with multi-slide handout grids (with optional note lines) and owner-opt-in *Slide + Speaker Notes* pages (`PRD REQ-010`). |
| **7** | #35 | **Editor Find & Replace + Opt-in Prose Spellcheck** | `S` | High | Add a source search/replace bar (`Ctrl+F`/`Ctrl+H`) that highlights matches and jumps preview to the matching slide, plus a toolbar toggle for `spellcheck` on `#source`. |
| **8** | #46 | **Advanced Charts (Stacked Bar, Dual-Axis Combo, Histogram, Boxplot, Heatmap, Waterfall, Funnel, Radar, Treemap)** | `S–M` | **Very High** | `echarts@6.1.0` is **already installed** and supports all of these natively; expand `fence-validation.ts` schema + ECharts option builder (closes PRD `REQ-017`). |
| **9** | #47 | **Local CSV / JSON File-Linked Charts** | `S–M` | High | Allow `"src": "assets/benchmarks.csv"` in ` ```chart ` fences, validated via `readDeckAsset` (`≤1 MB`, symlink-safe), snapshotted on `Present`, and inlined on `Export`. |
| **10** | #59 | **Declarative Fragment Reveal Effects** | `S` | Med-High | Add optional `effect="fade-up\|scale\|highlight"` on `:::reveal` blocks and stroke-draw animations on `<Arrow>` connectors in `styles.css`. |
| **11** | #45 | **Bundled Offline SVG `<Icon>` Component** | `S` | Med-High | Ship a compact, zero-network SVG icon map in `render.ts` for `<Card icon="cpu">` and inline `<Icon name="shield" />` *(excludes 3D `GLB` models)*. |
| **12** | #63 | **Auto-Advance Timings & Kiosk Loop Mode** | `XS–S` | Medium | Support `duration="10"` on `master`/`::slide` and `loop: true` in presenter and `export-player.ts` for unattended booth/lobby displays. |
| **13** | #37 | **RTL & BiDi (`dir="rtl\|auto"`) Slide Support** | `S` | Medium | Add `dir` setting on `slides.master` and `::slide` paired with CSS logical properties (`margin-inline`, `text-align: start`). |
| **14** | #17 | **Interactive `<SlideZoom>` / `<SectionZoom>` Cards** | `S–M` | High | Render clickable mini live previews of target `slideId`s on summary slides that jump to the target branch and return cleanly via `Parent`. |
| **15** | #62 | **Shared-Element Morph Transition** | `M` | High | Use Chromium's native `document.startViewTransition()` pairing matching element `id`s (`<Step id="...">`, headings, keyed code blocks) across adjacent slides. |
| **16** | #79 | **Slide Review & Live Comment Pins (`:::comment`)** | `S–M` | Med-High | Implement private author/presenter comment callouts & live parking-lot notes scoped in PRD `REQ-008` (`FR-060/061`), stripped from public exports by default. |
| **17** | #54 | **Scoped Local Audio (`<Audio src="assets/..." />`)** | `S–M` | Medium | Serve authorized `mp3`/`wav`/`ogg` assets via tokenized `talkAssetResponse` in `session.ts` with presenter playback controls. |
| **18** | #9 | **Reuse / Import Slides from Local `.mdx` Decks** | `M` | Med-High | Add an *Import slides* modal that compiles another local `.mdx` via `compileDeck()`, previews its slides, and copies chosen `::slide` blocks + referenced `assets/`. |
| **19** | #80 | **Visual Slide-by-Slide Diff (Draft vs. Disk / `git HEAD`)** | `M` | Med-High | Render `git show HEAD:<deck>` beside the active draft using `renderDeck()` to visually highlight changed slides before saving or committing. |
| **20** | #53 | **Scoped Local Video (`<Video src="assets/..." />`)** | `M` | High | Add HTTP `Range` streaming to `session.ts` asset routes for local `mp4`/`webm` playback, falling back to a `poster` frame in static PDF exports. |
| **21** | #8 | **Passphrase-Encrypted Offline HTML Export (`AES-GCM`)** | `M` | Medium | Encrypt `ExportDocumentData` inside exported `.html` using offline WebCrypto (`PBKDF2` + `AES-GCM`) with a browser password prompt *(excludes cloud AD IRM)*. |
| **22** | #74 | **Rehearse Timings & Local `.webm` Slide-Show Recording** | `M–L` | Med-High | Record per-slide split durations during practice runs and allow local browser `MediaRecorder` `.webm` capture with audio *(excludes cloud AI Speaker Coach)*. |
| **23** | #87 | **Automated Export to Video (`.webm`/`.mp4`) or Animated `GIF`** | `M–L` | Medium | Step through slides/reveals in headless Playwright recording frames/video automatically in `export.ts`. |
| **24** | #57 | **Permissioned Sandboxed React / JS Interactive Islands** | `L` | High | Planned in `Technical Design` (`REQ-005`, currently *Deferred*); requires runtime island bundler, device-local permission prompts, CSP sandbox isolation (`G-03`), and LAN parity (`G-02`). |

---

## 6. Features That Cannot / Should Not Be Implemented (`19 Excluded + 3 Bounded Ceilings`)

These capabilities conflict directly with `slides`'s foundational architecture (declarative `.md`/`.mdx` source of truth, responsive CSS layouts rather than pixel coordinates, single-owner `127.0.0.1` privacy, and zero external cloud/network dependencies).

### 6.1 Completely Excluded PowerPoint Features (`19 / 43` Missing)

| # | Audit # | PowerPoint Feature | Category | Why It Cannot / Should Not Be Implemented in `slides` | Idiomatic `slides` Alternative |
|---:|---:|---|---|---|---|
| 1 | #6 | **Native `.pptx` / `.ppt` / `.potx` / `.odp` Support** | Office Formats | OOXML stores absolute `(x, y, w, h)` shapes, theme XML matrices, and EMF blobs that cannot round-trip losslessly with clean declarative Markdown (`PRD §2` Non-Goal). | Author in `.md`/`.mdx`; distribute via vector `PDF` (`#82`) or airgapped `HTML` (`#83`). |
| 2 | #88 | **Export Handouts to Word (`.docx`)** | Office Formats | Generating binary Word OOXML duplicates effort when the source deck is already structured plain text (`PRD §2` Non-Goal). | Share `.md`/`.mdx` directly or export *Slide + Notes* PDF (`#85`). |
| 3 | #18 | **Rulers, Gridlines, Snap-to-Grid & Smart Guides** | Freeform Canvas | Elements are positioned automatically by CSS Grid/Flexbox layouts (`title-content`, `<Split>`, `<Cards>`), not manual mouse coordinates (`PRD §2`). | Use layout slots (`:::slot`), `<Split ratio="...">`, and `master` margin/padding percentages (`0–20%`). |
| 4 | #26 | **Visual Drag-and-Drop Master Placeholder Builder** | Freeform Canvas | Arbitrary user-drawn coordinate boxes break responsive container-query scaling (`cqw`) across screen sizes (`PRD §2`). | Compose from the 8 built-in layouts + `<Split>`, `<Stack>`, `<Panels>`, and `<Cards>`. |
| 5 | #36 | **Clipboard Paste Special (EMF/OLE) & Format Painter** | Freeform Canvas | Windows metafile/OLE clipboard payloads and per-box style brushes apply only to stateful WYSIWYG object canvases. | Reuse CSS theme tokens, `<Card tone="...">`, and Markdown snippets. |
| 6 | #43 | **Freeform Vector Shapes, Bezier Curves & Boolean Merge Shapes** | Freeform Canvas | Building Illustrator-style Union/Subtract/Intersect path editing inside a Markdown presenter bloats scope (`PRD §2` Non-Goal). | Author custom vector art externally (Figma/Excalidraw/Inkscape) and reference `assets/*.svg`, or use `<Flow>` / Mermaid. |
| 7 | #44 | **Object Arrange (Z-Order, Group/Ungroup, Align, Rotate)** | Freeform Canvas | Overlapping z-stacks and arbitrary rotation angles do not map to linear document flow. | Use `<Flow>`, `<Lane>`, `<Split>`, and `<Panels>` for deterministic spatial arrangement. |
| 8 | #48 | **Selection Pane (Layer Visibility & Lock Tree)** | Freeform Canvas | Exists only to manage overlapping z-ordered shapes on a freeform canvas. | Navigate slides and blocks cleanly via the Markdown source pane and Outline (`#11`). |
| 9 | #49 | **Eyedropper & 3D Shape Effects (Bevel, Glow, Reflection)** | Freeform Canvas | Per-object skeuomorphic 3D rendering effects add heavy UI/CSS complexity and degrade readability. | Use curated theme hex palettes (`surface`, `text`, `accent`, `muted`) and semantic card tones. |
| 10 | #51 | **Raster Image Editing (Background Cutout, Artistic Filters)** | Media Editor | ML background matting and destructive pixel filters belong in dedicated image tools, not a lightweight Bun executable. | Pre-edit assets externally; use layout slots (`title-image-*`, `image-full`) for non-destructive framing. |
| 11 | #60 | **Animation Timeline Pane, Motion Paths & Click Triggers** | Freeform Canvas | Keyframe timelines and Bezier motion paths require brittle object IDs and visual timing editors incompatible with plain Markdown. | Step through narrative states with `:::reveal{step="N"}` (`#58`), reveal presets (`#59`), or ID-matched Morph (`#62`). |
| 12 | #7 | **Cloud Sync, OneDrive AutoSave & Hosted Version History** | Cloud / Network | Requires remote accounts, servers, and network traffic—explicitly rejected in `PRD §2` for local ownership and airgapped privacy. | Store `.mdx` decks in Git or any user-chosen local/synced folder (`SLIDES_LIBRARY`). |
| 13 | #27 | **Cloud AI Design Ideas / Copilot** | Cloud / Network | Sending private slide text to external LLM/layout APIs violates the strict zero-unapproved-network guarantee (`PRD §2`). | Rely on built-in layouts, 21 sample compositions (`master-samples.ts`), and `slides lint` density checks. |
| 14 | #52 | **Online Stock Images / Web Picture Search** | Cloud / Network | Remote asset URLs and third-party search APIs break offline reproducibility and leak viewer IPs (`PRD §2`). | Save approved images locally under `<deck>/assets/` or `<library>/assets/` (`#50`). |
| 15 | #78 | **Real-Time Multi-User Cloud Co-Authoring** | Cloud / Network | Requires CRDT/OT relay infrastructure and multi-user authentication; `slides` binds authoring strictly to `127.0.0.1` (`PRD §2`). | Collaborate asynchronously via Git branches, pull requests, and `slides lint` in CI. |
| 16 | #16 | **Separate Notes Master & Handout Master WYSIWYG Editors** | Redundant UI | Maintaining two extra graphical master editors adds complexity with minimal value for technical presenters. | Use automatic print CSS templates for `2/3/4/6`-up handouts and Notes Pages (`#85`). |
| 17 | #55 | **Native OS Screen Recorder & Desktop Window Clipper** | OS / Hardware | Enumerating and silently clipping external OS windows requires platform-specific native hooks outside a portable Bun/browser host. | Use OS-native screenshot shortcuts (`Win+Shift+S` / `Cmd+Shift+4`) into `assets/` + `<Video>` (`#53`). |
| 18 | #56 | **Cameo (Live Webcam Composited Inside Slide Stage)** | OS / Hardware | Streaming live camera video to LAN viewers breaks the lightweight SSE state protocol and introduces audio/video privacy risks. | Present alongside standard conference video (Teams/Zoom) or local window layout. |
| 19 | #81 | **Add-in Marketplace, VBA Macros & Office Scripts** | Legacy Runtime | Third-party plugin distribution and Office macro runtimes are explicit `PRD §2` Non-Goals due to supply-chain and security surface. | Extend via built-in static components today, or device-local permissioned React islands (`#57`) later. |

### 6.2 Partial Sub-Capabilities Capped by Architecture (`3 / 17` Bounded Partials)

| # | Audit # | Feature | Safe Local Enhancement (`Can Do`) | Permanently Excluded Sub-Feature (`Cannot Do`) |
|---:|---:|---|---|---|
| 1 | #28 | **On-Slide Preview Editing** | Click-to-edit plain paragraphs (done) + headings and simple list items mapped back to `.mdx` lines. | Full canvas WYSIWYG editing of charts, Mermaid, code blocks, and multi-slot JSX components (`PRD §4 Won't Have`). |
| 2 | #29 | **Inline Text Styling** | Markdown `~~strikethrough~~`, `^sup^`/`~sub~`, `<Mark>`, `<Status>`, `<Badge>`, and semantic color spans. | Arbitrary per-character WordArt 3D extrusions, text warps, and freeform glyph kerning/outlines. |
| 3 | #72 | **Live Audience Broadcast** | Offline LAN SSE streaming (done) + generated SVG QR code for the LAN URL + lightweight viewer reactions. | Public-internet cloud relay, automatic router UPnP/NAT tunneling, or cross-device remote presenter control (`PRD §2`). |

---

## 7. Suggested Phased Delivery Waves

If building toward the **75% full-parity ceiling (`66 / 88`)**, grouping the highest-ROI items above into four incremental waves delivers maximum user value earliest with minimal risk:

- **Wave 1 — Quick Wins (`XS`, ~2–3 days total)**:
  Slide Transition presets (`#61`), `PNG`/`JPG`/`SVG` slide image export (`#86`), Presenter timer controls (`#66`), Markdown & `#slide-id` jump links (`#34`), Typography spacing tokens (`#38`), Document frontmatter metadata (`#5`), and 14 built-in themes (`#20`).
- **Wave 2 — Core Authoring & Presenter Ergonomics (`S`, ~1–1.5 weeks)**:
  Outline Duplicate/Delete/Reorder/Hide (`#11`), 2D Slide Sorter grid (`#15`), Live Slide Show Magnifier (`#73`), PDF Handouts & Notes Pages (`#85`), Library search + Slide-1 cover thumbnails (`#2`), Configurable aspect ratios (`#24`), Source Find & Replace + opt-in spellcheck (`#35`), Starter `.mdx` templates + sample insert (`#4`), and Image/pattern backgrounds (`#22`) + LAN QR code (`#72`).
- **Wave 3 — Technical Depth, Data & Rich Media (`S–M`, ~2–3 weeks)**:
  Advanced ECharts suite (`#46`), Local CSV/JSON file-linked charts (`#47`), Unified Undo/Redo + ink eraser (`#33`), Bundled `woff2` font embedding (`#25`), Rich tables (`#41`), `<SlideZoom>` cards (`#17`), Shared-ID Morph transition (`#62`), Offline `<Icon>` pack (`#45`), Fragment reveal effects (`#59`), Local `<Video>`/`<Audio>` (`#53`, `#54`), Reuse slides across `.mdx` decks (`#9`), Visual Git slide diff (`#80`), Slide comments (`#79`), Reloadable ink sidecars (`#70`), and WCAG 2.2 AA gate (`#76`).
- **Wave 4 — Specialized / Sandboxed Capabilities (`M–L`, optional)**:
  Kiosk auto-advance (`#63`), RTL/BiDi (`#37`), Passphrase-encrypted HTML export (`#8`), Rehearse timings & local `.webm` recording (`#74`), Automated video/GIF export (`#87`), and Permissioned sandboxed React/JS islands (`#57`).
