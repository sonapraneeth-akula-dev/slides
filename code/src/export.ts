import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Deck as SourceDeck } from './deck';
import { playableDeck, referencedAssets } from './deck';
import { buildEncryptedExportHtml, encryptHtmlPayload, normalizeExportPassphrase } from './encrypted-export';
import type { ExportDocumentData, ExportFrame } from './export-player';
import { buildMasterFontFaceCss } from './font-family';
import { encodeAnimatedGif, resolveExportFrameDelayMs, type GifFrameInput } from './gif-encoder';
import { buildHandoutCss, resolvePdfLayout, type PdfLayout } from './handouts';
import { getCatalog } from './runtime-data';
import { LibraryError, openDeck } from './library';
import { renderDeck } from './presentation-model';
import { current } from './profile-fs';
import type { Stroke } from './render';
import { getEmbeddedBundle } from './runtime-assets';
import { ensureSampleImage, readDeckAsset } from './sample-image';
import { sampleImageReference } from './sample-image-reference';
import { resolveAspectRatio, type AspectRatioSpec } from './slide-options';
import type { Talk } from './session';
import { createStoreZip, type ZipEntry } from './zip';

export type ExportFormat = 'html' | 'pdf' | 'png' | 'jpg' | 'svg' | 'webm' | 'gif';
export type RevealExportMode = 'final' | 'steps';

export interface ExportOptions {
  format: ExportFormat;
  revealMode?: RevealExportMode;
  includeMarks?: boolean;
  slideId?: string;
  pdfLayout?: PdfLayout;
  passphrase?: string;
  frameDelayMs?: number;
}

function buildExportLayoutCss(spec: AspectRatioSpec): string {
  return `
@page { size: ${spec.widthPx}px ${spec.heightPx}px; margin: 0; }
body.export-body { margin: 0; background: #0b111c; color: #e2e8f0; font-family: var(--font-sans, system-ui, -apple-system, sans-serif); }
.export-toolbar { position: sticky; top: 0; z-index: 10; display: flex; flex-wrap: wrap; align-items: center; gap: 10px; padding: 8px 16px; background: #0f172a; border-bottom: 1px solid #1e293b; }
.export-toolbar strong { margin-right: auto; font-size: 14px; color: #f8fafc; }
.export-toolbar span { font-size: 13px; color: #cbd5e1; font-variant-numeric: tabular-nums; }
.export-toolbar button { min-height: 28px; padding: 3px 9px; border: 1px solid #334155; border-radius: 0; background: #1e293b; color: #f8fafc; cursor: pointer; font: inherit; font-size: 13px; }
.export-toolbar button:hover:not(:disabled) { background: #334155; }
.export-toolbar button:disabled { opacity: 0.45; cursor: default; }
.export-deck { display: grid; gap: 24px; padding: 24px; max-width: ${spec.widthPx + 48}px; margin: 0 auto; }
body.export-body[data-mode="single"] .export-deck { padding: 16px; min-height: calc(100dvh - 52px); place-items: center; }
body.export-body[data-mode="single"] .export-slide:not([data-active="true"]) { display: none; }
.export-slide { width: min(100%, ${spec.widthPx}px); margin: 0 auto; }
.export-frame { position: relative; width: 100%; aspect-ratio: ${spec.cssRatio}; container-type: inline-size; overflow: hidden; box-shadow: 0 12px 32px rgba(0, 0, 0, 0.35); }
.export-frame .stage { width: 100%; height: 100%; font-size: clamp(12px, 1.8cqw, 24px); overflow: hidden; }
body.export-body[data-image-capture="true"] .export-deck { display: block; padding: 0; max-width: none; margin: 0; gap: 0; }
body.export-body[data-image-capture="true"] .export-slide { width: ${spec.widthPx}px; height: ${spec.heightPx}px; margin: 0; overflow: hidden; }
body.export-body[data-image-capture="true"] .export-frame { width: ${spec.widthPx}px; height: ${spec.heightPx}px; box-shadow: none; }
body.export-body[data-image-capture="true"] .export-frame .stage { font-size: 22px; }
.export-frame .special-fence[data-kind="mermaid"] { display: grid; place-items: center; min-height: min(32cqw, 300px); }
.export-frame .special-fence[data-kind="mermaid"] svg { max-width: 100%; max-height: min(38cqw, 340px); height: auto; }
@media print {
  html, body.export-body { background: #fff; margin: 0; padding: 0; }
  .export-toolbar { display: none !important; }
  .export-deck { display: block; padding: 0; max-width: none; margin: 0; }
  body.export-body[data-mode="single"] .export-slide:not([data-active="true"]) { display: block; }
  .export-slide { width: ${spec.widthPx}px; height: ${spec.heightPx}px; page-break-after: always; break-after: page; margin: 0; overflow: hidden; }
  .export-slide:last-child { page-break-after: auto; break-after: auto; }
  .export-frame { width: ${spec.widthPx}px; height: ${spec.heightPx}px; box-shadow: none; }
  .export-frame .stage { font-size: 22px; }
}
`;
}

const viewerControlScript = `(() => {
  const slides = [...document.querySelectorAll('.export-slide')];
  const deckEl = document.getElementById('export-deck');
  const prev = document.getElementById('export-prev');
  const next = document.getElementById('export-next');
  const modeBtn = document.getElementById('export-mode');
  const autoBtn = document.getElementById('export-autoplay');
  const counter = document.getElementById('export-counter');
  if (!slides.length || !prev || !next || !modeBtn || !counter) return;
  const loopEnabled = deckEl?.getAttribute('data-loop') === 'true';
  const hasDurations = slides.some(el => Number(el.getAttribute('data-duration')) > 0);
  let index = 0;
  let prevIdx = 0;
  let single = true;
  let autoPlaying = loopEnabled && hasDurations;
  let autoTimer = 0;
  const scheduleAuto = () => {
    clearTimeout(autoTimer);
    if (!autoPlaying || !single) return;
    const rawDur = Number(slides[index]?.getAttribute('data-duration'));
    const sec = Number.isFinite(rawDur) && rawDur > 0 ? rawDur : 10;
    autoTimer = setTimeout(() => {
      if (!autoPlaying || !single) return;
      if (index < slides.length - 1) { index++; update(); }
      else if (loopEnabled) { index = 0; update(); }
      else { autoPlaying = false; update(); }
    }, sec * 1000);
  };
  const update = () => {
    document.body.dataset.mode = single ? 'single' : 'continuous';
    const dir = index < prevIdx ? 'backward' : 'forward';
    slides.forEach((el, idx) => {
      el.setAttribute('data-active', String(idx === index));
      if (single && idx === index && index !== prevIdx) {
        const preset = el.getAttribute('data-transition') || 'none';
        const stg = el.querySelector('.stage');
        if (stg instanceof HTMLElement) {
          if (preset !== 'none' && preset !== 'cut' && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
            stg.dataset.transitionRun = preset + '-' + dir;
            stg.style.animation = 'none';
            void stg.offsetWidth;
            stg.style.removeProperty('animation');
          } else {
            delete stg.dataset.transitionRun;
          }
        }
      }
    });
    prevIdx = index;
    counter.textContent = single ? (index + 1) + ' / ' + slides.length : slides.length + (slides.length === 1 ? ' slide' : ' slides');
    prev.disabled = !single || index <= 0;
    next.disabled = !single || index >= slides.length - 1;
    modeBtn.textContent = single ? 'Continuous view' : 'Slide view';
    if (autoBtn) {
      autoBtn.setAttribute('aria-pressed', String(autoPlaying));
      autoBtn.textContent = autoPlaying ? 'Pause auto' : 'Auto-play';
    }
    scheduleAuto();
  };
  if (autoBtn) autoBtn.addEventListener('click', () => { autoPlaying = !autoPlaying; if (autoPlaying && !single) single = true; update(); });
  prev.addEventListener('click', () => { if (index > 0) { index--; update(); } });
  next.addEventListener('click', () => { if (index < slides.length - 1) { index++; update(); } });
  modeBtn.addEventListener('click', () => { single = !single; update(); });
  document.addEventListener('click', ev => {
    const sbBtn = ev.target instanceof Element ? ev.target.closest('.slide-sandbox-allow, .slide-sandbox-toggle') : null;
    if (sbBtn) {
      const card = sbBtn.closest('.slide-sandbox-card');
      const b64 = card ? card.getAttribute('data-sandbox-doc-b64') : null;
      const bodyEl = card ? card.querySelector('.slide-sandbox-body') : null;
      const topBtn = card ? card.querySelector('.slide-sandbox-toggle') : null;
      if (card && b64 && bodyEl) {
        ev.preventDefault();
        const active = card.getAttribute('data-sandbox-active') === 'true' && sbBtn.classList.contains('slide-sandbox-toggle');
        if (active) {
          card.setAttribute('data-sandbox-active', 'false');
          if (topBtn) { topBtn.textContent = 'Run island'; topBtn.setAttribute('aria-pressed', 'false'); }
          bodyEl.innerHTML = '<div class="slide-sandbox-prompt"><p>Device-local permission required to run this interactive island in an isolated sandbox.</p><button type="button" class="slide-sandbox-allow">Run interactive island</button></div>';
        } else {
          const bin = atob(b64);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          const htmlDoc = new TextDecoder('utf-8').decode(bytes);
          card.setAttribute('data-sandbox-active', 'true');
          if (topBtn) { topBtn.textContent = 'Stop island'; topBtn.setAttribute('aria-pressed', 'true'); }
          const iframe = document.createElement('iframe');
          iframe.className = 'slide-sandbox-frame';
          iframe.setAttribute('sandbox', 'allow-scripts');
          iframe.setAttribute('referrerpolicy', 'no-referrer');
          iframe.title = card.getAttribute('data-sandbox-title') || 'Interactive island';
          iframe.srcdoc = htmlDoc;
          bodyEl.replaceChildren(iframe);
        }
        return;
      }
    }
    const anchor = ev.target instanceof Element ? ev.target.closest('a') : null;
    if (!anchor) return;
    if (anchor.classList.contains('slide-invalid-link')) { ev.preventDefault(); return; }
    const targetId = anchor.getAttribute('data-slide-jump');
    if (!targetId) return;
    ev.preventDefault();
    const targetIdx = slides.findIndex(el => el.getAttribute('data-slide-id') === targetId);
    if (targetIdx < 0) return;
    if (single) { index = targetIdx; update(); }
    else slides[targetIdx].scrollIntoView({
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      block: 'start',
    });
  });
  document.addEventListener('keydown', ev => {
    if (!single || ev.altKey || ev.ctrlKey || ev.metaKey) return;
    if (ev.key === 'ArrowRight' || ev.key === 'PageDown' || ev.key === ' ') {
      if (index < slides.length - 1) { ev.preventDefault(); index++; update(); }
    } else if (ev.key === 'ArrowLeft' || ev.key === 'PageUp' || ev.key === 'Backspace') {
      if (index > 0) { ev.preventDefault(); index--; update(); }
    } else if (ev.key === 'Home') { ev.preventDefault(); index = 0; update(); }
    else if (ev.key === 'End') { ev.preventDefault(); index = slides.length - 1; update(); }
  });
  update();
})();`;

let cachedBaseCss: string | undefined;
let cachedPlayerJs: string | undefined;

async function loadExportCss(spec: AspectRatioSpec): Promise<string> {
  if (!cachedBaseCss) {
    const prebuilt = join(process.cwd(), 'build', 'export.css');
    if (existsSync(prebuilt)) {
      cachedBaseCss = await readFile(prebuilt, 'utf8');
    } else {
      const embedded = getEmbeddedBundle();
      if (embedded?.exportCss) {
        cachedBaseCss = embedded.exportCss;
      } else {
        const [appCss, hljsCss, katexRawCss] = await Promise.all([
          readFile(join(process.cwd(), 'src', 'styles.css'), 'utf8'),
          readFile(join(process.cwd(), 'node_modules', 'highlight.js', 'styles', 'github.css'), 'utf8'),
          readFile(join(process.cwd(), 'node_modules', 'katex', 'dist', 'katex.min.css'), 'utf8'),
        ]);
        cachedBaseCss = `${katexRawCss.replace(/@font-face\{[^}]*\}/g, '')}\n${hljsCss}\n${appCss}`;
      }
    }
  }
  return `${cachedBaseCss}\n${buildExportLayoutCss(spec)}`;
}

async function loadExportPlayerJs(): Promise<string> {
  if (cachedPlayerJs) return cachedPlayerJs;
  const prebuilt = join(process.cwd(), 'build', 'export-player.js');
  if (existsSync(prebuilt)) {
    cachedPlayerJs = await readFile(prebuilt, 'utf8');
    return cachedPlayerJs;
  }
  const embedded = getEmbeddedBundle();
  if (embedded?.exportPlayerJs) {
    cachedPlayerJs = embedded.exportPlayerJs;
    return cachedPlayerJs;
  }
  const built = await Bun.build({
    entrypoints: [join(process.cwd(), 'src', 'export-player.ts')],
    target: 'browser',
    minify: true,
  });
  const jsOut = built.outputs.find(out => out.path.endsWith('.js'));
  if (!built.success || !jsOut) throw new LibraryError(500, 'Export renderer bundle could not be built');
  cachedPlayerJs = await jsOut.text();
  return cachedPlayerJs;
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function usesSampleImage(deck: SourceDeck): boolean {
  if (deck.master.backgroundImage === sampleImageReference) return true;
  return deck.slides.some(slide =>
    slide.backgroundImage === sampleImageReference ||
    slide.items.some(item => item.text.includes(sampleImageReference)),
  );
}

function toDataUrl(bytes: Uint8Array, mime: string): string {
  return `data:${mime};base64,${Buffer.from(bytes).toString('base64')}`;
}

export function exportFilename(title: string, format: ExportFormat | 'zip', annotated = false, suffix = ''): string {
  const slug = title.trim().replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'presentation';
  return `${slug}${annotated ? '-annotated' : ''}${suffix}.${format}`;
}

export function buildSlideSvgDocument(frameOuterHtml: string, fullCss: string, widthPx: number, heightPx: number): string {
  const safeCss = fullCss.replace(/<\/style/gi, '<\\/style');
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<svg xmlns="http://www.w3.org/2000/svg" width="${widthPx}" height="${heightPx}" viewBox="0 0 ${widthPx} ${heightPx}">`,
    `<style>${safeCss}</style>`,
    `<foreignObject x="0" y="0" width="${widthPx}" height="${heightPx}">`,
    `<div xmlns="http://www.w3.org/1999/xhtml" class="export-body" data-image-capture="true" style="width:${widthPx}px;height:${heightPx}px;margin:0;overflow:hidden">${frameOuterHtml}</div>`,
    '</foreignObject>',
    '</svg>',
  ].join('\n');
}

function buildFrames(
  sourceDeck: SourceDeck,
  assetMap: Record<string, string>,
  strokes: Stroke[],
  revealMode: RevealExportMode,
  pdfLayout?: PdfLayout,
): ExportDocumentData {
  const rendered = renderDeck(sourceDeck);
  const notesBySlideId = pdfLayout === 'notes'
    ? new Map(sourceDeck.slides.map(src => [src.id, src.notes.join('\n')]))
    : null;
  const stage = {
    title: rendered.title,
    ...(rendered.docMeta ? { docMeta: rendered.docMeta } : {}),
    theme: rendered.theme,
    master: rendered.master,
    slides: rendered.slides,
    total: rendered.slides.length,
    assetMap,
  };
  const frames: ExportFrame[] = [];
  for (const slide of rendered.slides) {
    const steps = revealMode === 'steps'
      ? Array.from({ length: slide.reveals.length + 1 }, (_, step) => step)
      : [slide.reveals.length];
    for (const step of steps) {
      const slideNotes = notesBySlideId?.get(slide.id);
      frames.push({
        slide,
        step,
        strokes: strokes.filter(stroke => stroke.slideId === slide.id && (stroke.step ?? 0) <= step),
        ...(slideNotes !== undefined ? { notes: slideNotes } : {}),
      });
    }
  }
  return {
    stage,
    frames,
    catalogs: { 'slide-options': getCatalog('slide-options'), 'handout-layouts': getCatalog('handout-layouts') },
    ...(pdfLayout && pdfLayout !== 'slides' ? { pdfLayout } : {}),
  };
}

const inlineFaviconHref = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect x="8" y="4" width="22" height="16" fill="#3468d2"/><rect x="2" y="11" width="22" height="16" fill="#ffffff" stroke="#1d4aa0" stroke-width="2"/><rect x="6" y="15" width="11" height="2.6" fill="#152c54"/><rect x="6" y="20" width="8" height="2.2" fill="#3468d2"/><circle cx="18.8" cy="20.8" r="2.5" fill="#e6695f"/></svg>')}`;

function renderDocMetaHtml(docMeta?: SourceDeck['docMeta']): string {
  if (!docMeta) return '';
  const tags: string[] = [];
  if (docMeta.author) tags.push(`  <meta name="author" content="${escapeHtml(docMeta.author)}" />`);
  if (docMeta.description) tags.push(`  <meta name="description" content="${escapeHtml(docMeta.description)}" />`);
  if (docMeta.date) tags.push(`  <meta name="dcterms.date" content="${escapeHtml(docMeta.date)}" />`);
  if (docMeta.tags?.length) tags.push(`  <meta name="keywords" content="${escapeHtml(docMeta.tags.join(', '))}" />`);
  return tags.length ? `\n${tags.join('\n')}` : '';
}

function bootstrapRenderHtml(title: string, css: string, playerJs: string, data: ExportDocumentData, includeToolbar = false, imageCapture = false): string {
  const safeJson = JSON.stringify(data).replace(/</g, '\\u003c');
  const safeJs = playerJs.replace(/<\/script/gi, '<\\/script');
  const metaHtml = renderDocMetaHtml(data.stage.docMeta);
  const embeddedFontsCss = buildMasterFontFaceCss(data.stage.master, rel => data.stage.assetMap?.[rel] ?? null);
  const fullCss = embeddedFontsCss ? `${embeddedFontsCss}\n${css}` : css;
  const toolbar = includeToolbar
    ? `<header class="export-toolbar"><strong>${escapeHtml(title)}</strong><span id="export-counter"></span><button type="button" id="export-prev">Previous</button><button type="button" id="export-next">Next</button><button type="button" id="export-autoplay" aria-pressed="false">Auto-play</button><button type="button" id="export-mode">Continuous view</button></header>`
    : '';
  const controls = includeToolbar ? `<script>${viewerControlScript}</script>` : '';
  const bodyAttr = imageCapture ? ' data-image-capture="true"' : '';
  return `<!doctype html>
<html lang="en" data-export-static="true">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />${metaHtml}
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; media-src data:; font-src data:; frame-src 'self' data: about:; style-src 'unsafe-inline'; script-src 'unsafe-inline'" />
  <link rel="icon" type="image/svg+xml" href="${inlineFaviconHref}" />
  <title>${escapeHtml(title)}</title>
  <style>${fullCss.replace(/<\/style/gi, '<\\/style')}</style>
</head>
<body class="export-body"${bodyAttr}>
  ${toolbar}
  <main id="export-deck" class="export-deck"></main>
  <script id="slides-export-payload" type="application/json">${safeJson}</script>
  <script type="module">${safeJs}</script>
  ${controls}
</body>
</html>`;
}

function wrapStaticHtml(title: string, css: string, renderedInnerHtml: string, docMeta?: SourceDeck['docMeta'], embeddedFontsCss = '', loop = false): string {
  const metaHtml = renderDocMetaHtml(docMeta);
  const fullCss = embeddedFontsCss ? `${embeddedFontsCss}\n${css}` : css;
  const loopAttr = loop ? ' data-loop="true"' : '';
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />${metaHtml}
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; media-src data:; font-src data:; frame-src 'self' data: about:; style-src 'unsafe-inline'; script-src 'unsafe-inline'" />
  <link rel="icon" type="image/svg+xml" href="${inlineFaviconHref}" />
  <title>${escapeHtml(title)}</title>
  <style>${fullCss.replace(/<\/style/gi, '<\\/style')}</style>
</head>
<body class="export-body">
  <header class="export-toolbar">
    <strong>${escapeHtml(title)}</strong>
    <span id="export-counter"></span>
    <button type="button" id="export-prev">Previous</button>
    <button type="button" id="export-next">Next</button>
    <button type="button" id="export-autoplay" aria-pressed="false">Auto-play</button>
    <button type="button" id="export-mode">Continuous view</button>
  </header>
  <main id="export-deck" class="export-deck"${loopAttr}>${renderedInnerHtml}</main>
  <script>${viewerControlScript}</script>
</body>
</html>`;
}

const systemBrowserPaths = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/usr/bin/microsoft-edge',
];

async function resolveChromiumExecutable(): Promise<{ chromium?: typeof import('playwright-core').chromium; executablePath: string } | null> {
  const override = process.env.SLIDES_CHROMIUM_PATH;
  if (override !== undefined) {
    if (!override || override === 'none' || !existsSync(override)) return null;
    try {
      const { chromium } = await import('playwright-core');
      return { chromium, executablePath: override };
    } catch {
      return { executablePath: override };
    }
  }
  let pwMod: typeof import('playwright-core') | undefined;
  try { pwMod = await import('playwright-core'); } catch { /* standalone binary without node_modules */ }
  const candidates = [
    pwMod ? (() => { try { return pwMod.chromium.executablePath(); } catch { return ''; } })() : '',
    ...systemBrowserPaths,
  ];
  const executablePath = candidates.find(candidate => candidate && existsSync(candidate));
  return executablePath ? { chromium: pwMod?.chromium, executablePath } : null;
}

async function printPdfViaBrowserCli(executablePath: string, html: string): Promise<Uint8Array<ArrayBuffer>> {
  const dir = await mkdtemp(join(tmpdir(), 'slides-pdf-'));
  const htmlPath = join(dir, 'deck.html');
  const pdfPath = join(dir, 'deck.pdf');
  const profileDir = join(dir, 'profile');
  try {
    await writeFile(htmlPath, html, 'utf8');
    await new Promise<void>((resolve, reject) => {
      const child = spawn(executablePath, [
        '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
        '--no-pdf-header-footer', '--virtual-time-budget=4000',
        `--user-data-dir=${profileDir}`, `--print-to-pdf=${pdfPath}`,
        pathToFileURL(htmlPath).href,
      ], { stdio: 'ignore' });
      const timer = setTimeout(() => { child.kill(); reject(new Error('Browser PDF export timed out')); }, 25_000);
      child.once('error', err => { clearTimeout(timer); reject(err); });
      child.once('exit', code => {
        clearTimeout(timer);
        if (code === 0 && existsSync(pdfPath)) resolve();
        else reject(new Error(`Browser PDF export exited with code ${code}`));
      });
    });
    return new Uint8Array(await readFile(pdfPath));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

function packageSlideImages(
  title: string,
  format: 'png' | 'jpg' | 'svg',
  annotated: boolean,
  frames: readonly ExportFrame[],
  buffers: readonly Uint8Array[],
  singleSlideId?: string,
): { bytes: Uint8Array<ArrayBuffer>; mime: string; filename: string } {
  const mime = format === 'png' ? 'image/png' : format === 'jpg' ? 'image/jpeg' : 'image/svg+xml; charset=utf-8';
  if (buffers.length === 1) {
    const out = new Uint8Array(new ArrayBuffer(buffers[0].byteLength));
    out.set(buffers[0]);
    const suffix = singleSlideId ? `-${singleSlideId}` : '';
    return { bytes: out, mime, filename: exportFilename(title, format, annotated, suffix) };
  }
  const padWidth = Math.max(2, String(buffers.length).length);
  const slideCounts = new Map<string, number>();
  for (const frame of frames) slideCounts.set(frame.slide.id, (slideCounts.get(frame.slide.id) ?? 0) + 1);
  const entries: ZipEntry[] = buffers.map((data, idx) => {
    const frame = frames[idx];
    const safeId = frame.slide.id.replace(/[^A-Za-z0-9_-]+/g, '-');
    const stepPart = (slideCounts.get(frame.slide.id) ?? 0) > 1 ? `-step-${frame.step}` : '';
    return {
      name: `${String(idx + 1).padStart(padWidth, '0')}-${safeId}${stepPart}.${format}`,
      data,
    };
  });
  return {
    bytes: createStoreZip(entries),
    mime: 'application/zip',
    filename: exportFilename(title, 'zip', annotated, `-${format}-slides`),
  };
}

async function renderArtifact(
  data: ExportDocumentData,
  format: ExportFormat,
  annotated: boolean,
  singleSlideId?: string,
  passphrase?: string,
  frameDelayMs?: number,
): Promise<{ bytes: Uint8Array<ArrayBuffer>; mime: string; filename: string }> {
  let validPassphrase: string | undefined;
  try {
    validPassphrase = format === 'html' ? normalizeExportPassphrase(passphrase) : undefined;
  } catch (err) {
    throw new LibraryError(400, err instanceof Error ? err.message : 'Invalid passphrase');
  }
  const ratioSpec = resolveAspectRatio(data.stage.master?.aspectRatio);
  const pdfSpec = format === 'pdf' ? resolvePdfLayout(data.pdfLayout, ratioSpec) : resolvePdfLayout('slides', ratioSpec);
  const isImageFormat = format === 'png' || format === 'jpg' || format === 'svg';
  const isAnimatedFormat = format === 'webm' || format === 'gif';
  const [baseExportCss, playerJs, browserInfo] = await Promise.all([
    loadExportCss(ratioSpec),
    loadExportPlayerJs(),
    resolveChromiumExecutable(),
  ]);
  const css = pdfSpec.id !== 'slides'
    ? `${baseExportCss}\n${buildHandoutCss(pdfSpec, ratioSpec.cssRatio)}`
    : baseExportCss;
  const filename = exportFilename(
    data.stage.title,
    format,
    annotated,
    format === 'pdf' ? pdfSpec.filenameSuffix : validPassphrase ? '-encrypted' : '',
  );
  if (!browserInfo) {
    if (format === 'pdf' || isImageFormat || isAnimatedFormat || validPassphrase) {
      throw new LibraryError(503, `Chromium browser not found; install Microsoft Edge, Google Chrome, or Playwright Chromium to export ${format.toUpperCase()}`);
    }
    const fallbackHtml = bootstrapRenderHtml(data.stage.title, css, playerJs, data, true);
    return { bytes: new Uint8Array(Buffer.from(fallbackHtml, 'utf8')), mime: 'text/html; charset=utf-8', filename };
  }
  if (!browserInfo.chromium) {
    if (format === 'html') {
      if (validPassphrase) {
        throw new LibraryError(503, 'Playwright runtime required for passphrase-encrypted HTML export');
      }
      const fallbackHtml = bootstrapRenderHtml(data.stage.title, css, playerJs, data, true);
      return { bytes: new Uint8Array(Buffer.from(fallbackHtml, 'utf8')), mime: 'text/html; charset=utf-8', filename };
    }
    if (isImageFormat || isAnimatedFormat) {
      throw new LibraryError(503, `Playwright runtime required to export ${format.toUpperCase()}`);
    }
    if (current().protected) {
      // The only PDF path without Playwright prints from a temp file, which would hold the deck in plaintext.
      throw new LibraryError(503, 'Playwright runtime required to export PDF from a protected profile');
    }
    const pdfBytes = await printPdfViaBrowserCli(browserInfo.executablePath, bootstrapRenderHtml(data.stage.title, css, playerJs, data, false));
    return { bytes: pdfBytes, mime: 'application/pdf', filename };
  }
  const browser = await browserInfo.chromium.launch({ executablePath: browserInfo.executablePath, headless: true });
  try {
    const viewportW = format === 'pdf' ? pdfSpec.pageWidthPx : ratioSpec.widthPx;
    const viewportH = format === 'pdf' ? pdfSpec.pageHeightPx : ratioSpec.heightPx;
    const context = await browser.newContext({ viewport: { width: viewportW, height: viewportH }, reducedMotion: 'reduce' });
    const page = await context.newPage();
    await page.route('**/*', route => route.abort());
    await page.setContent(bootstrapRenderHtml(data.stage.title, css, playerJs, data, false, isImageFormat || isAnimatedFormat), { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(
      () => document.documentElement.dataset.exportReady === 'true' || Boolean(document.documentElement.dataset.exportError),
      undefined,
      { timeout: 25_000 },
    );
    const renderError = await page.evaluate(() => document.documentElement.dataset.exportError);
    if (renderError) throw new LibraryError(500, `Export rendering failed: ${renderError}`);
    if (format === 'pdf') {
      const pdfBuffer = await page.pdf({
        width: `${pdfSpec.pageWidthPx}px`,
        height: `${pdfSpec.pageHeightPx}px`,
        printBackground: true,
        margin: { top: '0', right: '0', bottom: '0', left: '0' },
      });
      return { bytes: new Uint8Array(pdfBuffer), mime: 'application/pdf', filename };
    }
    if (format === 'png' || format === 'jpg') {
      const framesLoc = page.locator('.export-slide .export-frame');
      const count = await framesLoc.count();
      const shots: Uint8Array[] = [];
      for (let i = 0; i < count; i++) {
        const buf = await framesLoc.nth(i).screenshot({
          type: format === 'jpg' ? 'jpeg' : 'png',
          ...(format === 'jpg' ? { quality: 92 } : {}),
        });
        shots.push(new Uint8Array(buf));
      }
      return packageSlideImages(data.stage.title, format, annotated, data.frames, shots, singleSlideId);
    }
    if (format === 'svg') {
      const embeddedFontsCss = buildMasterFontFaceCss(data.stage.master, rel => data.stage.assetMap?.[rel] ?? null);
      const fullCss = embeddedFontsCss ? `${embeddedFontsCss}\n${css}` : css;
      const outerHtmlList = await page.locator('.export-slide .export-frame').evaluateAll(nodes => nodes.map(node => node.outerHTML));
      const svgBuffers = outerHtmlList.map(outerHtml =>
        new Uint8Array(Buffer.from(buildSlideSvgDocument(outerHtml, fullCss, ratioSpec.widthPx, ratioSpec.heightPx), 'utf8')),
      );
      return packageSlideImages(data.stage.title, 'svg', annotated, data.frames, svgBuffers, singleSlideId);
    }
    const masterDur = typeof data.stage.master?.duration === 'number' ? data.stage.master.duration : undefined;
    if (format === 'gif') {
      const framesLoc = page.locator('.export-slide .export-frame');
      const count = await framesLoc.count();
      const targetW = Math.min(ratioSpec.widthPx, 640);
      const targetH = Math.max(1, Math.round(ratioSpec.heightPx * (targetW / ratioSpec.widthPx)));
      const gifFrames: GifFrameInput[] = [];
      for (let i = 0; i < count; i++) {
        const pngBuf = await framesLoc.nth(i).screenshot({ type: 'png' });
        const pngB64 = Buffer.from(pngBuf).toString('base64');
        const rgbaB64 = await page.evaluate(
          async ({ b64, w, h }) => {
            const bin = atob(b64);
            const arr = new Uint8Array(bin.length);
            for (let k = 0; k < bin.length; k++) arr[k] = bin.charCodeAt(k);
            const bmp = await createImageBitmap(new Blob([arr], { type: 'image/png' }));
            const canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            const ctx2d = canvas.getContext('2d')!;
            ctx2d.drawImage(bmp, 0, 0, w, h);
            bmp.close();
            const imgData = ctx2d.getImageData(0, 0, w, h).data;
            let raw = '';
            const chunk = 0x8000;
            for (let off = 0; off < imgData.length; off += chunk) {
              raw += String.fromCharCode(...imgData.subarray(off, off + chunk));
            }
            return btoa(raw);
          },
          { b64: pngB64, w: targetW, h: targetH },
        );
        const rgba = new Uint8Array(Buffer.from(rgbaB64, 'base64'));
        const delayMs = resolveExportFrameDelayMs(data.frames[i]?.slide.duration, masterDur, frameDelayMs ?? 1500);
        gifFrames.push({ width: targetW, height: targetH, rgba, delayMs });
      }
      const gifBytes = encodeAnimatedGif(gifFrames, data.stage.master?.loop !== false);
      return { bytes: gifBytes, mime: 'image/gif', filename };
    }
    if (format === 'webm') {
      if (current().protected) {
        // Playwright can only record video to a folder, which would hold the deck in plaintext.
        throw new LibraryError(400, 'Video export is not available in a protected profile. Export to PDF, HTML or GIF instead.');
      }
      const staticInnerHtml = await page.locator('#export-deck').innerHTML();
      const embeddedFontsCss = buildMasterFontFaceCss(data.stage.master, rel => data.stage.assetMap?.[rel] ?? null);
      const fullCss = embeddedFontsCss ? `${embeddedFontsCss}\n${css}` : css;
      const recW = Math.min(ratioSpec.widthPx, 1280);
      const recH = Math.max(1, Math.round(ratioSpec.heightPx * (recW / ratioSpec.widthPx)));
      const videoTmpDir = await mkdtemp(join(tmpdir(), 'slides-webm-export-'));
      try {
        const recContext = await browser.newContext({
          viewport: { width: ratioSpec.widthPx, height: ratioSpec.heightPx },
          recordVideo: { dir: videoTmpDir, size: { width: recW, height: recH } },
        });
        const recPage = await recContext.newPage();
        await recPage.route('**/*', route => route.abort());
        const showHtml = `<!doctype html><html><head><meta charset="UTF-8" /><style>${fullCss.replace(/<\/style/gi, '<\\/style')}\nbody.export-body[data-mode="single"] .export-deck{padding:0;min-height:0}</style></head><body class="export-body" data-image-capture="true" data-mode="single"><main id="export-deck" class="export-deck">${staticInnerHtml}</main></body></html>`;
        await recPage.setContent(showHtml, { waitUntil: 'domcontentloaded' });
        for (let i = 0; i < data.frames.length; i++) {
          await recPage.evaluate(activeIdx => {
            const nodes = document.querySelectorAll<HTMLElement>('.export-slide');
            nodes.forEach((el, idx) => el.setAttribute('data-active', String(idx === activeIdx)));
          }, i);
          const waitMs = resolveExportFrameDelayMs(data.frames[i]?.slide.duration, masterDur, frameDelayMs ?? 1200);
          await recPage.waitForTimeout(waitMs);
        }
        const vidHandle = recPage.video();
        await recContext.close();
        if (!vidHandle) throw new LibraryError(500, 'Playwright video recorder did not produce a video file');
        const vidPath = await vidHandle.path();
        const webmBytes = new Uint8Array(await readFile(vidPath));
        return { bytes: webmBytes, mime: 'video/webm', filename };
      } finally {
        await rm(videoTmpDir, { recursive: true, force: true });
      }
    }
    const staticInnerHtml = await page.locator('#export-deck').innerHTML();
    const embeddedFontsCss = buildMasterFontFaceCss(data.stage.master, rel => data.stage.assetMap?.[rel] ?? null);
    if (validPassphrase) {
      const fullCss = embeddedFontsCss ? `${embeddedFontsCss}\n${css}` : css;
      const envelope = await encryptHtmlPayload(
        {
          title: data.stage.title,
          fullCss,
          renderedInnerHtml: staticInnerHtml,
          loop: data.stage.master?.loop === true,
        },
        validPassphrase,
      );
      const encHtml = buildEncryptedExportHtml(envelope, viewerControlScript, inlineFaviconHref);
      return { bytes: new Uint8Array(Buffer.from(encHtml, 'utf8')), mime: 'text/html; charset=utf-8', filename };
    }
    const html = wrapStaticHtml(data.stage.title, css, staticInnerHtml, data.stage.docMeta, embeddedFontsCss, data.stage.master?.loop === true);
    return { bytes: new Uint8Array(Buffer.from(html, 'utf8')), mime: 'text/html; charset=utf-8', filename };
  } finally {
    await browser.close();
  }
}

function filterFramesBySlideId(data: ExportDocumentData, slideId?: string): ExportDocumentData {
  if (!slideId) return data;
  const filtered = data.frames.filter(frame => frame.slide.id === slideId);
  if (!filtered.length) throw new LibraryError(404, `Slide "${slideId}" was not found in exportable deck`);
  return { ...data, frames: filtered };
}

export async function exportDeckArtifact(deckId: string, options: ExportOptions) {
  const opened = await openDeck(deckId);
  if (!opened.deck) throw new LibraryError(422, 'Fix source diagnostics before exporting', opened.diagnostics);
  const playable = playableDeck(opened.deck);
  if (!playable.slides.length) throw new LibraryError(422, 'Deck has no visible slides to export');
  const assetMap: Record<string, string> = {};
  if (usesSampleImage(playable)) {
    const sampleBytes = await ensureSampleImage();
    assetMap[sampleImageReference] = toDataUrl(sampleBytes, 'image/svg+xml');
  }
  for (const rel of referencedAssets(playable)) {
    const asset = await readDeckAsset(deckId, rel);
    if (asset) assetMap[rel] = toDataUrl(asset.bytes, asset.mime);
  }
  const pdfLayout = options.format === 'pdf' ? options.pdfLayout : undefined;
  const data = filterFramesBySlideId(
    buildFrames(playable, assetMap, [], options.revealMode === 'steps' ? 'steps' : 'final', pdfLayout),
    options.slideId,
  );
  return renderArtifact(data, options.format, false, options.slideId, options.passphrase, options.frameDelayMs);
}

export async function exportTalkArtifact(talk: Talk, options: ExportOptions) {
  const assetMap: Record<string, string> = {};
  if (usesSampleImage(talk.deck)) {
    const sampleBytes = await ensureSampleImage();
    assetMap[sampleImageReference] = toDataUrl(sampleBytes, 'image/svg+xml');
  }
  for (const [rel, asset] of talk.assets.entries()) {
    assetMap[rel] = toDataUrl(asset.bytes, asset.mime);
  }
  const includeMarks = options.includeMarks !== false;
  const strokes: Stroke[] = includeMarks
    ? talk.marks.map(mark => ({
      slideId: mark.slideId,
      step: mark.step,
      tool: mark.tool === 'highlight' ? 'highlighter' : 'pen',
      color: mark.color,
      width: mark.width,
      points: mark.points,
    }))
    : [];
  const pdfLayout = options.format === 'pdf' ? options.pdfLayout : undefined;
  const data = filterFramesBySlideId(
    buildFrames(talk.deck, assetMap, strokes, options.revealMode === 'steps' ? 'steps' : 'final', pdfLayout),
    options.slideId,
  );
  return renderArtifact(data, options.format, includeMarks && strokes.length > 0, options.slideId, options.passphrase, options.frameDelayMs);
}
