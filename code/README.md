# Local slides

A local-first slide editor and presenter built with Astro, TypeScript, Bun, and ECharts. The Bun host serves the owner UI on loopback, writes deck source to local `.md`/`.mdx` files, and can open a separate read-only audience listener on a selected LAN interface. See [STATUS.md](STATUS.md) for implemented, limited, deferred, and unverified features.

## Run

Install Bun, then from this directory run the integrated development server:

```powershell
bun install
bun run dev
```

Open the URL printed as **Slides development** (normally `http://127.0.0.1:18062`; another free port if 18062 is busy). This starts Astro with browser live reload and the loopback Bun API together, without a build. The UI shows a **DEV MODE** badge. API source edits hot-reload the Bun host automatically. A backend restart rotates the owner token and ends active presentation sessions; the next owner request refreshes the token once, and End returns to the editor if the session has already gone away. Save drafts before editing backend code, and start a new presentation after a restart. Stop both servers with Ctrl+C. Running `astro dev` alone does not provide the application API.
The integrated command can run alongside another Astro dev server on a different port; set `SLIDES_DEV_PORT` to require a specific free port. LAN sharing in dev mode uses audience assets from the most recent `bun run build`; build once before testing LAN sharing. **Share on LAN** offers the machine's non-loopback IPv4 interfaces (loopback such as `127.0.0.1` cannot reach other devices) and one port; if it is busy, the next free port up to 100 higher is used. Each LAN audience tab can set an optional name (saved in that browser; blank shows as `Guest`, at most 40 characters). While sharing, everyone sees connected viewers as initial-letter circles with the name on hover; only the presenter's hover also shows the viewer's IP. Viewers drop off five seconds after their tab stops polling. Names are self-reported and unverified. The local Audience window is not counted.

For a built run without the development badge, or a standalone single-file executable:

```powershell
bun run build
bun run start
# Or build a standalone executable (build\slides.exe on Windows, build/slides on macOS/Linux):
bun run build:bin
.\build\slides.exe [path\to\deck.mdx]
.\build\slides.exe lint path\to\deck.mdx
```

Open the loopback URL printed by the host on the same machine (`slides [file.mdx]` mints a one-use `#ticket=...` launch URL and opens the deck directly in the draft editor). Keep the process running while editing or presenting. For checks, run `bun run check`, `bun run lint ./public/feature-tour.mdx`, `bun run build`, `bun run test`, and `bun run test:e2e` (requires the Playwright Chromium browser; install it with `bunx playwright install chromium` if missing). No cloud account is required.

The library can create a starter deck from a presentation name: `Test Presentation` becomes `Test-Presentation.mdx`, while the deck title remains `Test Presentation`. Spaces in new filenames become hyphens; enter a `.md` suffix to use that format instead of the default `.mdx`. Opened files without a title (or with the starter placeholder `Untitled presentation`) display their filename without its extension as the title. Use the pencil beside the title in the editor and press Enter to set an independent title in the source. The library can also open an existing absolute `.md`/`.mdx` file path, hide an entry without deleting its file, or relink a moved file. The library shows **Your presentations** and **Feature tours** separately. **Explore latest feature tour** opens the bundled edition in the feature-tour folder. When the bundle changes, an unchanged installed copy is updated and other provably unchanged obsolete copies are removed. An unchanged numbered copy moves back to `Slides-Feature-Tour.mdx` when that name is free. Edited tours are preserved; a numbered copy is used if the canonical filename belongs to an edited tour. The editable deck shows sections, layouts, images, code, terminal commands, cards, callouts, highlights, tables, charts, Mermaid, math, notes, reveals, and per-slide metadata. The bundled source is `public\feature-tour.mdx`; older unchanged `.md` tour copies are recognized and renamed; the app does not expose its source over the audience listener.

By default personal decks are created under `%USERPROFILE%\Presentations` (or `~/Presentations`), while app-managed tour copies, the catalog (`.slides-library.json`), and bundled assets live under `%USERPROFILE%\.slides`: tours in `.slides\feature-tours` and the sample image in `.slides\assets`. The example image is copied once and never overwritten if edited. Opening a deck outside the default folders registers its path without moving it. Set `SLIDES_LIBRARY` to an absolute path to use a different app-data folder; with this override, personal decks are placed in its `presentations` subfolder and tours in its `feature-tours` subfolder, keeping test and portable libraries self-contained. On first startup after upgrading, decks previously stored directly in `.slides` move safely into these separate folders; catalog entries and hidden status are retained. The earlier copy-first import from `code\library` still preserves that repository directory as a backup. If a destination contains different content, migration stops without overwriting either file; resolve the conflict before restarting. Stop any older app process before upgrading. Save edits before presenting. Invalid source remains editable and reports diagnostics; presentation requires a current valid compiled deck.

## Profiles

The **Default** profile has no password and keeps today's plain `.md`/`.mdx` files in the folders described above, so you can still edit them outside the app and use the CLI. Add profiles from the **Profile** button in the header. Each other profile needs a password, and its whole library (decks, sidecar annotations, assets, the catalog, feature tours) is held in memory and stored only as encrypted files under `<library>\.web-kit\profiles`. A protected library never exists as plain files, so it cannot be opened with `slides deck.mdx`, `slides lint` or from the disk, and **Open file** and the git baseline are unavailable in it. A profile stays unlocked across reloads until you lock it or it is idle for 30 minutes.

- **Talks:** a talk started from a protected profile can be watched by anyone with its audience link, with no password. Locking the profile ends the talk and closes its LAN listener.
- **Exports:** exports build in memory. PDF needs the Playwright browser in a protected profile (the plain-file fallback is refused), and WebM records through one temporary video file that is deleted when the export ends.
- **Backups:** `~/app-backups/slides/<env>/<profile>/` (set `WEB_KIT_BACKUP_DIR` to use another root). Default backups include its `presentations`, `feature-tours` and `templates` folders.
- **New computer:** copy the `app-backups` folder across, run `git submodule update --init` (the profiles package lives in the private `web-kit` repository, so this public repository needs access to it), start the app, then choose **Profile → Back up or restore → Choose backup folder** and enter the profile password.

## Deck source

The source is **declarative Markdown/MDX**, not executable MDX. Deck options live in YAML frontmatter. Each `::slide` directive has a stable ID; `parent` makes a nested section, and `layout` selects a supported layout. Body text accepts Markdown, fenced code, KaTeX math, a bounded Mermaid subset, and inline JSON charts, plus the static built-in components described below. For example:

````markdown
---
slides:
  formatVersion: 1
  title: Example
  master:
    theme: signal
    metadata:
      metadataBottomRight: "none"
      metadataBottomCenter: "slideNumber"
---

::slide{id="opening" section="Introduction" layout="title-content" metadataBottomRight="none"}
# Opening

A **local** presentation.

:::notes
Private speaker notes.
:::

:::reveal{step="1"}
This appears after the first advance.
:::

```chart
{"type":"bar","labels":["Before","After"],"series":[{"name":"Count","data":[2,5]}]}
```
````

Built-in components render static HTML only: attributes are plain quoted strings, and anything else (other tags, `{expressions}`, spread props, imports) is a source diagnostic. Put block tags on their own lines; their content is ordinary Markdown.

````mdx
<Cards>
<Card title="Write">
Plain **Markdown** inside every card.
</Card>
</Cards>

<Callout type="tip" title="Optional title">
`type` is `note` (default), `tip`, or `warning`.
</Callout>

Inline <Mark note="optional note">highlighted text</Mark> with a visible note, <Status tone="ok">colored status text</Status> (`ok`, `accent`, `muted`), or <Badge tone="red">pill badges</Badge> (`red`, `amber`, `blue`, `green`, `teal`, `purple`, `muted`).

Asymmetric layouts, semantic card tones (`blue`, `teal`, `green`, `amber`, `red`, `purple`, `dark`), KPI stats, numbered `<Steps>`/`<StepItem>`, per-slide `theme`/`eyebrow`/`subtitle` attributes, and rich chart annotations (`showValues`, `valueSuffix`, `yMax`, `lines`, `zones`, `annotations` with routed SVG arrows, and per-series `color`/`style`/`area`/`pointColors`) are demonstrated end-to-end in **Open LeakMon showcase** (`public\leakmon-showcase.mdx`).

Multi-plane architecture flows combine swimlane `<Lane>` columns (`<Flow layout="rows">` for horizontal multi-track milestone timelines, or direct horizontal `<Step>` cards without `<Lane>`), `<Step id="..." badge="..." tone="...">` cards, and auto-routed `<Arrow from="..." to="..." style="solid|dashed" />` SVG connectors, while `<Panels>` / `<Panel title="..." href="..." link="..." footer="...">` frames side-by-side screenshots or tables with a linked header bar and bottom caption strip:

````mdx
<Flow>
<Lane title="1 · Workflow">
<Step id="trigger" title="Trigger" tone="accent">
Starts async job · <Status tone="ok">3.3s hold</Status>
</Step>
</Lane>
<Lane title="2 · Target">
<Step id="host" title="Locked Host">
Runs isolated replay
</Step>
</Lane>
<Arrow from="trigger" to="host" />
</Flow>
````

```typescript title="slides.ts" showLineNumbers {2,4-5}
// filename header, language badge, line numbers, highlighted lines 2 and 4-5
```

```terminal title="Setup"
$ bun install
Lines starting with "$ " are commands; the others are output.
```
````

Speaker notes are stored inside each deck's `.md` or `.mdx` file, between `:::notes` and `:::` under the relevant `::slide` (as above). The installed tour is normally `%USERPROFILE%\.slides\feature-tours\Slides-Feature-Tour.mdx`; a numbered copy is retained if that filename belongs to a user-edited tour. Notes are visible only in the presenter's **Speaker notes** panel, not on the slide or in the audience view. The tour button opens the current edition without overwriting edited copies.

Use `:::slot{name="..."}` for layout-specific regions. Layouts: `blank`, `title-content`, `two-columns`, `three-columns`, `picture-text`, `title-image-left`, `title-image-right`, and `image-full`. The two title-image layouts put Markdown heading/subtitle text in one half and an `image` slot in the other; the bundled image fills the full height of its half. `image-full` fills the entire 16:9 slide from an image in the body (cropping as needed). For example, `::slide{id="cover" layout="title-image-left"}` with `# Title` followed by `:::slot{name="image"}`, `![Landscape](assets/sample-landscape.svg)`, and `:::`. The same image can fill an entire slide via `::slide{id="photo" layout="image-full"}` followed by that image Markdown. The sample gallery groups 21 examples into collapsible types, including multiple title, content, image, bar/line/donut chart, table, code, diagram, and math compositions. Samples do not add slides to a deck.

The normal outline and preview group **adjacent** slides into collapsible sections without reordering them or changing `parent`-based slide navigation and insertion. Set `section="Introduction"` on each desired `::slide`, or use **Section and slide metadata** above the preview to edit the name; a blank section input chooses a slide-type category automatically. Toggle **Hide slide title** (or set `hideTitle="true"` on `::slide`) to hide a slide's leading Markdown heading from the rendered stage while keeping it in the outline, presenter jump list, and `slideTitle` metadata; slides can also omit `#` headings entirely (optionally setting `title="..."` on `::slide`) so multi-component compositions such as KPI `<Cards>` above a ````chart```` use the full stage height. Repeating a section name later creates a new contiguous group rather than moving slides across the deck. Six metadata positions (top/bottom × left/center/right) can show the slide number / total, presentation title, slide title, footer text, logo text, or nothing. They are stored under `slides.master.metadata` as shown above; existing flat `slides.master.metadataBottomRight`-style fields remain readable and move into the subsection when edited in settings. Define an override on a slide directive, such as `metadataBottomRight="none"` or `metadataTopCenter="slideTitle"`, to replace the master position for **that slide only**. Choose **Inherit master setting** in its slide settings to remove the override. Defining the same master position both flat and nested reports a diagnostic; invalid section names and metadata values also report diagnostics. Configure slide numbers with a position selector; the old footer-number checkbox is no longer displayed. Existing `footerNumber: true` still shows the count at bottom right unless overridden there; footer text defaults to bottom left. These slide options persist in the source and also apply to presenter and audience views.

Themes: `signal`, `paper`, `midnight`, `forest`, `slate`, `sand`, `ocean`, `ember`, `mono`, `nord`, `solar`, `rose`, `cobalt`, `emerald`. Master settings are grouped by Theme, Heading, Body, Code, Placements, Margins, and Padding. The active Master settings button is highlighted in the outline while the source/split/preview buttons are deselected; selecting a slide or adding one returns to the editor. Heading placement (`left`, `center`, `right`) aligns slide headings; each margin and padding side takes a number from 0 to 20 (CSS percentages of available width). Margins inset the slide content; padding adds space inside the content area. The included image can be used with `![Landscape](assets/sample-landscape.svg)`, and authorized local raster/SVG images under `<deck-folder>/assets/` or `<library>/assets/` (`png`, `jpg`, `jpeg`, `webp`, `gif`, `svg`) render across editor, presenter, audience, and exports with symlink and remote-URL rejection; missing or disallowed paths show an unavailable-image fallback. Slide layout types appear above both the sample stage and each normal editor preview without an enclosing card. Renaming one `::slide` ID in the source automatically updates its `parent` references and any `slides.layouts` key, then autosaves the resulting source; prose and code fences are left unchanged. Add child slide inserts after the highlighted slide's descendants; Add slide inserts a root slide after the highlighted top-level section. Both actions select the new slide and place the source caret at its directive, first bringing previously displaced slide blocks into outline order if needed. The preview supports direct edits to plain-text paragraphs when source is valid; edit Markdown structure and rich content in the source pane. Code fences display highlighted code but never run it; JSX, imports, expressions, and components other than the static built-ins are not supported. Tables have bold headers and alternating rows; the master Mermaid example uses a larger vertical flowchart for legibility.

The home screen groups new/open actions beside the feature-tour introduction rather than repeating a library title in the header. The editor and slides use system UI fonts by default; code uses the system monospace font. In **Master settings**, choose **Browse installed fonts** to grant the browser access to local font families, then select a heading, body, or code font from the lists. After permission is granted once, the lists refill automatically each time Master settings opens. This needs a browser with Local Font Access support (Chromium-based, such as Edge or Chrome) and permission from the user; if unavailable or denied, system defaults and existing saved font selections remain usable. Font names are saved in the deck source, but another device needs the same fonts installed to render them identically. Size controls offer 12–120 and margin/padding controls offer 0–20 as dropdowns. Existing fractional values remain selected as saved options and can still be edited in the source.

## Present and share

Start a presentation from a valid saved deck. Presenter controls include slide/reveal navigation, notes, a timer, pointer, drawing, blank canvas, blackout, and a local audience window. The audience URL is read-only; it receives a sanitized projection of the frozen deck and live presentation state, not speaker notes, local file paths, or the owner token. Audience reconnect requests current state. Ending a talk with ink requires explicit confirmation to discard the marks.

To share over LAN, pick one of the machine's LAN interfaces and a port in the presenter UI. The host starts a separate audience-only listener and returns its URL (**Copy audience URL** in the presenter panel copies it); allow that port through local firewall settings as needed (see below). Reachability from another device is **not automatically verified**. Share links grant view access to the current session; use a trusted network, avoid posting the URL publicly, and stop sharing/end the session when finished. Owner editing/API access remains bound to loopback.

### LAN troubleshooting (Windows)

1. **Same network?** Run `ipconfig` on both machines, or run this on the host: `Get-NetIPAddress -AddressFamily IPv4 | Select-Object IPAddress,PrefixLength,InterfaceAlias`. The machines are on the same subnet when the address bits covered by the prefix length match. For example, `10.26.2.225/17` covers `10.26.0.0`–`10.26.127.255`, so `10.26.0.54` is on the same subnet.
2. **Test from the other machine** while sharing: `Test-NetConnection <host-ip> -Port 50000`. `TcpTestSucceeded : True` means the port is reachable. Ping alone is unreliable because firewalls often drop it.
3. **Network profile.** `Get-NetConnectionProfile` shows `Public` or `Private`. Public blocks inbound connections by default. Either add the port rule below, or mark a trusted network Private (admin): `Set-NetConnectionProfile -InterfaceAlias "<alias>" -NetworkCategory Private`.
4. **Allow the port range** (admin PowerShell). Scope the rule to your subnet:

   ```powershell
   New-NetFirewallRule -DisplayName "Slides LAN" -Direction Inbound -Protocol TCP -LocalPort 50000-50100 -RemoteAddress 10.26.0.0/17 -Action Allow -Profile Any
   ```

5. **Remove app block rules.** If the Windows "Allow access?" prompt for `bun.exe` was dismissed or cancelled, Windows adds an inbound **Block** rule for `bun.exe`. Block rules override allow rules, so the port rule alone will not work. List and disable them (admin):

   ```powershell
   Get-NetFirewallRule -Direction Inbound -Action Block -Enabled True | Where-Object { ($_ | Get-NetFirewallApplicationFilter).Program -match '\\bun\.exe$' } | Disable-NetFirewallRule
   ```

6. **Confirm the listener** on the host: `Get-NetTCPConnection -State Listen -LocalPort 50000`. It should show the chosen LAN IP, owned by `bun.exe`.
7. **Undo when finished:** `Remove-NetFirewallRule -DisplayName "Slides LAN"`. Re-enable the app rules with `Get-NetFirewallRule -DisplayName bun.exe | Enable-NetFirewallRule`.

If the test still fails, the network may isolate clients (common on guest or corporate Wi‑Fi). Corporate and privacy VPNs usually route traffic away from the LAN. Mesh VPNs such as Tailscale or ZeroTier work: their `100.x`-style interface appears in the share interface list.

Theme, view selection, Save, Present, and Export form one editor toolbar that wraps together on narrow screens. Save is enabled only while the deck has unsaved changes (including before autosave finishes). The Export menu in editor and presenter modes exports self-contained offline HTML (with interactive slide/continuous controls and static SVG charts/Mermaid) and 16:9 Chromium PDF without speaker-note leakage; in presenter mode **Save annotations** and the end-session prompt export annotated slides before marks are discarded. Presenter view also renders a live 16:9 next-reveal/next-slide preview and streams slide state, laser pointer coordinates, and viewer presence over Server-Sent Events (with `/state` polling fallback). See [ASSUMPTIONS.md](ASSUMPTIONS.md) for scope decisions and [STATUS.md](STATUS.md) for evidence gaps.

Gallery images, charts, and Mermaid diagrams are sized to fit inside the 16:9 settings preview; these gallery-specific limits do not change authored slide or presentation rendering. In presenter and audience views, a standalone Mermaid diagram uses the space remaining beneath its heading and above the footer rather than a height based on browser width.
