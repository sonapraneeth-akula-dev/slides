import './catalog-preload';
import { clearTheme, deleteSlide, duplicateSlide, editableBlocks, findSlideOffset, hasUniqueSlideIds, insertSampleSlide, insertSlide, layouts, moveSlide, propagateSlideIdChange, replaceEditableBlock, setDeckTitle, setDocumentMeta, setLayout, setMaster, setSlideBackground, setSlideBackgroundImage, setSlideDir, setSlideHidden, setSlideHideTitle, setSlideMetadata, setSlideSection, setSlideSpacing, setSlideTheme, setSlideTransition, setTheme, themeNames, type DocumentMetaField } from './source-edit';
import { appendSlideComment, toggleSlideCommentResolved, type LiveParkingNote } from './comments';
import { builtInTemplates, type DeckTemplateOption } from './templates';
import { markdown, overlayMode, renderStage, themePresets, type Deck, type DocumentMeta, type Slide, type Snapshot, type Stage, type Stroke } from './render';
import { drawStage, drawViewport } from './stage-view';
import { DEFAULT_MAGNIFIER_VIEWPORT, panMagnifier, stepMagnifierZoom, type MagnifierViewport } from './magnifier';
import { masterSamples } from './master-samples';
import { aspectRatioSpecs, aspectRatios, backgroundStyles, metadataPositions, metadataValues, textDirections, transitionPresets, typographySpacingSpecs, type MetadataKey, type TypographySpacingKey } from './slide-options';
import { preferredScrollBehavior } from './a11y';
import { validFontFamily } from './font-family';
import { canRedo, canUndo, createHistory, pushHistory, redoHistory, undoHistory, type HistoryState } from './history';
import { isValidPdfLayout, pdfLayoutOptions, pdfLayouts, type PdfLayout } from './handouts';
import { resolveAutoAdvanceDuration, resolveNextAutoStep } from './kiosk';
import { filterAndSortLibrary, type LibrarySort } from './library-filter';
import { computeSorterDropSide, resolveSorterDropTarget } from './sorter';
import { computeDeckVisualDiff } from './slide-diff';
import { findSourceMatches, replaceAllMatches, replaceMatchAt, type SearchMatch } from './search-replace';
import { createTimerState, elapsedSeconds, formatElapsed, formatWallClock, resetTimer, setTimerTarget, timerPace, toggleTimerClock, toggleTimerPause, type PresenterTimerState } from './presenter-timer';
import { applyRehearsedDurationsToSource, createRehearsalState, pauseRehearsal, pickSupportedRecordingMime, recordingFilename, resetRehearsal, snapshotRehearsalSplits, startRehearsal, transitionRehearsalSlide, type RehearsalState } from './rehearse-record';
import { renderQrSvg } from './qr-svg';
import { consumeEventStream } from './sse';
import { renderViewers, type Viewer } from './viewers';
import { startRemoteProfiles } from '@web-kit/profiles/browser';

type CoverPreview = { title: string; theme: string; master: Record<string, unknown>; slide: Slide; assetBase?: string };
type LibraryEntry = {
  id: string; name: string; title?: string; deckTitle?: string; path: string;
  kind: 'tour' | 'presentation'; missing?: boolean; updatedAt?: number; docMeta?: DocumentMeta; cover?: CoverPreview;
};
type Diagnostic = { severity: string; message: string; code?: string; sourceSpan?: { start?: number; end?: number }; slideId?: string };
type DeckResponse = { text: string; revision: string; deck: Deck | null; diagnostics: Diagnostic[] };
type SessionResponse = { sessionId: string; localKey: string; returnSlideId?: string | null; parkingLot?: LiveParkingNote[]; hasMarks?: boolean; hasSavedMarks?: boolean; snapshot: Snapshot; notes: Record<string, string> };
type BootstrapResponse = { token: string; library: LibraryEntry[]; templates?: DeckTemplateOption[]; devMode: boolean; interfaces: string[]; initialDeckId?: string };
type Page = 'library' | 'editor' | 'presentation';
type View = 'source' | 'split' | 'preview';

const $ = <T extends Element = HTMLElement>(id: string): T => {
  const element = document.querySelector<T>(`[id="${CSS.escape(id)}"]`);
  if (!element) throw new Error(`Missing interface element: ${id}`);
  return element;
};
const text = (id: string, value: string) => { $(id).textContent = value; };
const sourceInput = $<HTMLTextAreaElement>('source');
let page: Page = 'library';
let token = '';
let library: LibraryEntry[] = [];
let libraryQuery = '';
let librarySort: LibrarySort = 'name';
let deckId = '';
let revision = '';
let savedText = '';
let sourceNewline: '\n' | '\r\n' = '\n';
let lastRenamableSource = '';
let validText = '';
let compiled: Deck | null = null;
let selected = '';
let view: View = 'split';
let sorterGrid = false;
let draggedSlideId = '';
let findBarOpen = false;
let activeMatchIndex = -1;
let spellcheckEnabled = false;
let outlineHidden = false;
let splitPercent = 50;
let compileGeneration = 0;
let compileTimer: ReturnType<typeof setTimeout> | undefined;
let saveTimer: ReturnType<typeof setTimeout> | undefined;
let saving: Promise<boolean> | undefined;
let conflicted = false;
let diskConflict: { diskRevision: string; diskText: string; draftText: string } | null = null;
let session: SessionResponse | null = null;
let sharing = false;
let shareUrl = '';
let lastRenderedQrUrl = '';
let shareViewers: Viewer[] = [];
let tool: 'pen' | 'highlighter' | 'eraser' | 'laser' | 'zoom' | null = null;
let drawing: { points: Array<{ x: number; y: number }>; pointer: number } | null = null;
let erasingPointerId: number | null = null;
let lastEraseSent = 0;
let magnifierViewport: MagnifierViewport = DEFAULT_MAGNIFIER_VIEWPORT;
let panningZoom: { pointerId: number; lastX: number; lastY: number; moved: number } | null = null;
let lastViewportSent = 0;
let editorHistory: HistoryState<string> = createHistory('');
let historyDebounce: ReturnType<typeof setTimeout> | undefined;
let applyingHistory = false;
let eventPending = false;
let timerState: PresenterTimerState = createTimerState(0);
let rehearsalState: RehearsalState = createRehearsalState();
let activeRecorder: MediaRecorder | null = null;
let autoAdvanceEnabled = false;
let lastAutoStepKey = '';
let slideEnteredAt = 0;
let pollTicks = 0;
let presenterStreamAbort: AbortController | null = null;
let lastPointerSent = 0;
let lastUpNextKey = '';
let toastTimer: ReturnType<typeof setTimeout> | undefined;
const outlineCollapsed = new Set<string>();
const previewCollapsed = new Set<string>();

class ApiError extends Error {
  constructor(readonly status: number, message: string, readonly data: unknown) { super(message); }
}

/** Exchanges the launch ticket for the owner token. Returns the deck to open first, if any. */
async function launch(): Promise<string | undefined> {
  try { token = sessionStorage.getItem('slides-owner-token') ?? ''; } catch { /* sessionStorage unavailable */ }
  const ticketMatch = /^#ticket=([A-Za-z0-9_-]+)$/.exec(location.hash);
  if (!ticketMatch) return undefined;
  try { history.replaceState(null, '', `${location.pathname}${location.search}`); } catch { /* keep loading */ }
  const response = await fetch('/api/launch', { method: 'POST', headers: { 'X-Slides-Ticket': ticketMatch[1] } });
  if (!response.ok) throw new Error('This launch link has expired. Start Slides again.');
  const data = await response.json() as { token: string; initialDeckId?: string };
  token = data.token;
  try { sessionStorage.setItem('slides-owner-token', token); } catch { /* ignore */ }
  return data.initialDeckId;
}

/** The shared profiles dialog makes its own requests, which need the owner token too. */
function authorizeProfileRequests(): void {
  const send = globalThis.fetch;
  globalThis.fetch = Object.assign((input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input, location.href);
    if (url.origin !== location.origin || !url.pathname.startsWith('/api/profiles')) return send(input, init);
    const request = new Request(input, init);
    request.headers.set('X-Slides-Token', token);
    return send(request);
  }, send);
}

async function loadBootstrap(): Promise<BootstrapResponse> {
  const headers = { 'X-Slides-Token': token };
  const response = await fetch('/api/bootstrap', { cache: 'no-store', headers });
  if (!response.ok) throw new Error(`Bootstrap failed (${response.status}). Start with bun run dev or bun run start.`);
  const data: unknown = await response.json();
  if (!data || typeof data !== 'object' || !('token' in data) || typeof data.token !== 'string' ||
      !data.token || !('library' in data) || !Array.isArray(data.library) ||
      !('devMode' in data) || typeof data.devMode !== 'boolean') {
    throw new Error('Application bootstrap returned invalid data.');
  }
  try { sessionStorage.setItem('slides-owner-token', data.token); } catch { /* ignore */ }
  return data as BootstrapResponse;
}

async function request<T>(path: string, method = 'GET', body?: object): Promise<T> {
  const payload = body ? JSON.stringify(body) : undefined;
  const send = () => fetch(path, {
    method,
    headers: { 'X-Slides-Token': token, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(payload ? { body: payload } : {}),
  });
  const read = async (response: Response): Promise<unknown> => {
    if (response.status === 204) return null;
    if (!response.headers.get('content-type')?.includes('application/json')) {
      throw new Error(`Application API returned a non-JSON response (${response.status}). Start the app with bun run dev or bun run start.`);
    }
    return response.json();
  };
  let response = await send();
  let data = await read(response);
  if (response.status === 403 && data && typeof data === 'object' && 'error' in data &&
      data.error === 'Owner token required') {
    token = (await loadBootstrap()).token;
    response = await send();
    data = await read(response);
  }
  if (!response.ok) {
    const detail = data && typeof data === 'object' && 'error' in data && typeof data.error === 'string'
      ? data.error : `Request failed (${response.status}).`;
    throw new ApiError(response.status, detail, data);
  }
  return data as T;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
function notify(value: string): void {
  const toast = $('toast');
  toast.textContent = value;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, 6000);
}
function show(next: Page): void {
  page = next;
  for (const name of ['library', 'editor', 'presentation'] as const) {
    $(`${name}-page`).hidden = name !== next;
  }
  $('editor-actions').hidden = next !== 'editor';
  $('presenter-actions').hidden = next !== 'presentation';
  $('toggle-outline').hidden = next !== 'editor';
  $('edit-title').hidden = next !== 'editor';
  $('title-input').hidden = true;
  $('page-title').hidden = next === 'library';
  $('app').setAttribute('aria-busy', 'false');
}
function errorNotice(error: unknown): void { notify(message(error)); }
function dialog(id: string): HTMLDialogElement { return $<HTMLDialogElement>(id); }
function isDirty(): boolean { return !!deckId && sourceInput.value !== savedText; }
function updateSaveButton(): void {
  $('save').toggleAttribute('disabled', page !== 'editor' || !isDirty() || !!saving);
}
function optionLabel(value: string): string {
  return value.replace(/-/g, ' ').replace(/\b[a-z]/g, letter => letter.toUpperCase());
}
function status(value: string, warn = false): void {
  const pill = $('save-status');
  pill.hidden = false;
  pill.textContent = value;
  pill.classList.toggle('warning', warn);
}

function renderLibrary(): void {
  const filtered = filterAndSortLibrary(library, libraryQuery, librarySort);
  const personal = filtered.filter(entry => entry.kind !== 'tour');
  const tours = filtered.filter(entry => entry.kind === 'tour');
  const totalPersonal = library.filter(entry => entry.kind !== 'tour').length;
  const totalTours = library.filter(entry => entry.kind === 'tour').length;
  const hasFilter = libraryQuery.trim().length > 0;
  text('library-count', hasFilter
    ? `${personal.length} of ${totalPersonal} presentation${totalPersonal === 1 ? '' : 's'}`
    : `${personal.length} presentation${personal.length === 1 ? '' : 's'}`);
  text('tour-count', hasFilter
    ? `${tours.length} of ${totalTours} tour${totalTours === 1 ? '' : 's'}`
    : `${tours.length} tour${tours.length === 1 ? '' : 's'}`);
  const list = $('deck-list');
  const tourList = $('tour-list');
  list.replaceChildren();
  tourList.replaceChildren();
  if (!personal.length) {
    list.textContent = hasFilter
      ? 'No presentations match your search.'
      : 'No presentations yet. Create or open one to get started.';
  }
  if (!tours.length) {
    tourList.textContent = hasFilter
      ? 'No feature tours match your search.'
      : 'No feature tours yet. Explore the latest tour above.';
  }
  for (const entry of filtered) {
    const card = document.createElement('article');
    card.className = 'deck-card';
    const coverHost = document.createElement('div');
    coverHost.className = 'deck-cover';
    if (entry.cover) {
      const coverStage = document.createElement('div');
      coverStage.className = 'stage deck-cover-stage';
      coverStage.setAttribute('aria-hidden', 'true');
      coverHost.append(coverStage);
      const stageModel: Stage = {
        title: entry.cover.title,
        theme: entry.cover.theme,
        master: entry.cover.master,
        slides: [entry.cover.slide],
        total: 1,
        ...(entry.cover.assetBase ? { assetBase: entry.cover.assetBase } : {}),
      };
      void renderStage(coverStage, stageModel, entry.cover.slide, 0).catch(() => {});
    } else {
      const placeholder = document.createElement('div');
      placeholder.className = 'deck-cover-placeholder';
      placeholder.textContent = entry.missing ? 'Missing file' : 'Preview unavailable';
      coverHost.append(placeholder);
    }
    const title = document.createElement('h3');
    title.textContent = entry.name;
    const path = document.createElement('p');
    path.className = 'deck-path';
    path.textContent = entry.path;
    const actions = document.createElement('div');
    actions.className = 'actions';
    const open = document.createElement('button');
    open.type = 'button';
    open.textContent = entry.missing ? 'Relink' : 'Edit deck';
    open.addEventListener('click', () => {
      if (entry.missing) {
        const input = $<HTMLInputElement>('deck-path');
        input.value = entry.path;
        input.focus();
        input.dataset.relinkId = entry.id;
        notify('Enter the new absolute path, then choose Relink file.');
        text('open', 'Relink file');
      } else void openDeck(entry.id);
    });
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = 'Remove from library';
    remove.setAttribute('aria-label', `Remove ${entry.name} from library (file remains on disk)`);
    remove.addEventListener('click', async () => {
      if (!confirm(`Remove "${entry.name}" from your library? The file stays on disk.`)) return;
      try {
        library = (await request<{ library: LibraryEntry[] }>('/api/library', 'POST', { action: 'remove', id: entry.id })).library;
        renderLibrary();
      } catch (error) { errorNotice(error); }
    });
    actions.append(open, remove);
    card.append(coverHost, title);
    if (entry.docMeta) {
      const bylineParts = [entry.docMeta.author, entry.docMeta.date].filter(Boolean);
      if (bylineParts.length) {
        const byline = document.createElement('p');
        byline.className = 'deck-meta';
        byline.textContent = bylineParts.join(' · ');
        card.append(byline);
      }
      if (entry.docMeta.description) {
        const desc = document.createElement('p');
        desc.className = 'deck-description';
        desc.textContent = entry.docMeta.description;
        card.append(desc);
      }
      if (entry.docMeta.tags?.length) {
        const tagRow = document.createElement('div');
        tagRow.className = 'deck-tags';
        for (const tag of entry.docMeta.tags) {
          const pill = document.createElement('span');
          pill.className = 'deck-tag';
          pill.textContent = tag;
          tagRow.append(pill);
        }
        card.append(tagRow);
      }
    }
    card.append(path);
    if (entry.missing) {
      const missing = document.createElement('p');
      missing.className = 'warning-text';
      missing.textContent = 'File missing — relink to its new location.';
      card.append(missing);
    }
    card.append(actions);
    (entry.kind === 'tour' ? tourList : list).append(card);
  }
}

async function libraryAction(payload: object): Promise<void> {
  try {
    const result = await request<{ library: LibraryEntry[]; id?: string }>('/api/library', 'POST', payload);
    library = result.library;
    renderLibrary();
    const entry = payload as { action: string; id?: string; name?: string; path?: string };
    if (entry.action === 'create' || entry.action === 'open' || entry.action === 'demo') {
      const added = library.find(item => item.id === result.id);
      if (added) await openDeck(added.id);
      else notify('Added to library. Select the deck to edit it.');
    } else if (entry.action === 'relink' && entry.id) await openDeck(entry.id);
  } catch (error) { errorNotice(error); }
}

async function openDeck(id: string): Promise<void> {
  if (isDirty() && !confirm('Your changes are not saved. Leave this deck?')) return;
  try {
    if (saving) await saving;
    const result = await request<DeckResponse>(`/api/decks/${encodeURIComponent(id)}`);
    clearTimeout(saveTimer);
    clearTimeout(compileTimer);
    ++compileGeneration;
    deckId = id;
    sourceNewline = result.text.includes('\r\n') ? '\r\n' : '\n';
    sourceInput.value = result.text;
    savedText = sourceInput.value;
    lastRenamableSource = savedText;
    clearTimeout(historyDebounce);
    editorHistory = createHistory(savedText);
    updateHistoryButtons();
    revision = result.revision;
    compiled = result.deck;
    outlineCollapsed.clear();
    previewCollapsed.clear();
    validText = result.deck ? savedText : '';
    conflicted = false;
    diskConflict = null;
    selected = result.deck?.order[0] || result.deck?.slides[0]?.id || '';
    text('source-file', library.find(item => item.id === id)?.path || '');
    text('page-title', result.deck?.title || library.find(item => item.id === id)?.name || 'Editor');
    setView('split');
    show('editor');
    updateDiagnostics(result.diagnostics);
    updateEditor();
    updateSaveButton();
    if (result.deck) status('Saved');
    else status('Source has errors — edit to preview', true);
  } catch (error) { errorNotice(error); }
}

function scrollSourceToOffset(start: number, end = start): void {
  const len = sourceInput.value.length;
  const clampedStart = Math.max(0, Math.min(start, len));
  const clampedEnd = Math.max(clampedStart, Math.min(end, len));
  sourceInput.setSelectionRange(clampedStart, clampedEnd);
  if (sourceInput.clientWidth <= 0) return;
  const style = getComputedStyle(sourceInput);
  const mirror = document.createElement('div');
  mirror.setAttribute('aria-hidden', 'true');
  Object.assign(mirror.style, {
    position: 'fixed', visibility: 'hidden', pointerEvents: 'none', top: '0', left: '-9999px',
    boxSizing: 'border-box', width: `${sourceInput.clientWidth}px`,
    paddingTop: style.paddingTop, paddingRight: style.paddingRight,
    paddingBottom: style.paddingBottom, paddingLeft: style.paddingLeft,
    fontFamily: style.fontFamily, fontSize: style.fontSize, fontWeight: style.fontWeight,
    fontStyle: style.fontStyle, lineHeight: style.lineHeight, letterSpacing: style.letterSpacing,
    tabSize: style.tabSize, whiteSpace: 'pre-wrap',
    overflowWrap: style.overflowWrap || 'anywhere', wordBreak: style.wordBreak,
  });
  mirror.append(document.createTextNode(sourceInput.value.slice(0, clampedStart)));
  const marker = document.createElement('span');
  marker.textContent = '\u200b';
  mirror.append(marker);
  document.body.append(mirror);
  const paddingTop = parseFloat(style.paddingTop) || 0;
  const targetTop = Math.max(0, marker.offsetTop - paddingTop);
  mirror.remove();
  const maxScroll = Math.max(0, sourceInput.scrollHeight - sourceInput.clientHeight);
  sourceInput.scrollTop = Math.min(targetTop, maxScroll);
}

function scrollSourceToSlide(id: string): void {
  const offset = findSlideOffset(sourceInput.value, id);
  if (offset !== null) scrollSourceToOffset(offset);
}

function setView(next: View): void {
  const fromPreviewOnly = view === 'preview';
  view = next;
  $('master-pane').hidden = true;
  $('editor-panes').hidden = false;
  $('editor-panes').dataset.view = next;
  syncEditorNavigation();
  if (fromPreviewOnly && next !== 'preview' && selected) scrollSourceToSlide(selected);
}
function syncEditorNavigation(): void {
  const settingsActive = !$('master-pane').hidden;
  for (const button of document.querySelectorAll<HTMLButtonElement>('button[data-view]')) {
    button.setAttribute('aria-pressed', String(!settingsActive && button.dataset.view === view));
  }
  document.querySelector('#settings-button')?.setAttribute('aria-current', settingsActive ? 'page' : 'false');
  for (const button of document.querySelectorAll<HTMLButtonElement>('.outline-item')) {
    button.setAttribute('aria-current', String(!settingsActive && button.dataset.slideId === selected));
  }
  $('show-preview').hidden = settingsActive || view !== 'source';
}
function updateDiagnostics(diagnostics: Diagnostic[] = []): void {
  const area = $('diagnostics');
  area.replaceChildren();
  for (const item of diagnostics) {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = item.severity === 'error' ? 'diagnostic error' : 'diagnostic warning-text';
    row.textContent = `${item.severity.toUpperCase()}${item.code ? ` ${item.code}` : ''}: ${item.message}`;
    row.addEventListener('click', () => {
      setView('source');
      if (item.slideId && compiled?.slides.some(slide => slide.id === item.slideId)) selectSlide(item.slideId);
      if (item.sourceSpan?.start !== undefined) {
        sourceInput.focus();
        scrollSourceToOffset(item.sourceSpan.start, item.sourceSpan.end ?? item.sourceSpan.start);
      }
    });
    area.append(row);
  }
  if (!diagnostics.length) area.textContent = 'No diagnostics';
}

function setSpellcheck(enabled: boolean): void {
  spellcheckEnabled = enabled;
  sourceInput.spellcheck = enabled;
  sourceInput.setAttribute('spellcheck', String(enabled));
  $('toggle-spellcheck').setAttribute('aria-pressed', String(enabled));
  try { localStorage.setItem('slides-spellcheck', enabled ? '1' : '0'); } catch { /* ignore */ }
}

function currentFindMatches(): SearchMatch[] {
  const query = $<HTMLInputElement>('find-query').value;
  const caseSensitive = $<HTMLInputElement>('find-case').checked;
  return findSourceMatches(sourceInput.value, query, { caseSensitive });
}

function refreshFindCount(matches = currentFindMatches()): SearchMatch[] {
  if (!matches.length) {
    activeMatchIndex = -1;
    text('find-count', '0 / 0');
    return matches;
  }
  if (activeMatchIndex < 0 || activeMatchIndex >= matches.length) activeMatchIndex = 0;
  text('find-count', `${activeMatchIndex + 1} / ${matches.length}`);
  return matches;
}

function revealFindMatch(stepDelta: 0 | 1 | -1, keepQueryFocus = true): void {
  const matches = currentFindMatches();
  if (!matches.length) {
    refreshFindCount(matches);
    return;
  }
  if (activeMatchIndex < 0) activeMatchIndex = 0;
  else if (stepDelta !== 0) activeMatchIndex = (activeMatchIndex + stepDelta + matches.length) % matches.length;
  else if (activeMatchIndex >= matches.length) activeMatchIndex = 0;
  refreshFindCount(matches);
  const match = matches[activeMatchIndex];
  scrollSourceToOffset(match.start, match.end);
  if (match.slideId && compiled?.slides.some(item => item.id === match.slideId) && selected !== match.slideId) {
    selected = match.slideId;
    updateOutline();
    for (const card of document.querySelectorAll<HTMLElement>('.preview-card')) {
      card.classList.toggle('selected', card.dataset.slideId === selected);
    }
    document.querySelector<HTMLElement>(`.preview-card[data-slide-id="${CSS.escape(selected)}"]`)
      ?.scrollIntoView({ block: 'nearest', behavior: preferredScrollBehavior(matchMedia('(prefers-reduced-motion: reduce)').matches) });
  }
  if (keepQueryFocus) $<HTMLInputElement>('find-query').focus();
}

function setFindBarOpen(open: boolean, focusReplace = false): void {
  findBarOpen = open;
  $('source-find-bar').hidden = !open;
  $('toggle-find').setAttribute('aria-pressed', String(open));
  if (!open) {
    sourceInput.focus();
    return;
  }
  if (!$('master-pane').hidden) setView(view);
  if (view === 'preview') setView('split');
  const queryInput = $<HTMLInputElement>('find-query');
  if (sourceInput.selectionEnd > sourceInput.selectionStart) {
    const sel = sourceInput.value.slice(sourceInput.selectionStart, sourceInput.selectionEnd);
    if (sel.length <= 120 && !/[\r\n]/.test(sel)) queryInput.value = sel;
  }
  refreshFindCount();
  if (focusReplace) $<HTMLInputElement>('replace-text').focus();
  else { queryInput.focus(); queryInput.select(); }
}

function selectSlide(id: string): void {
  if (!$('master-pane').hidden) setView(view);
  selected = id;
  const group = groupSlides(compiled?.slides || []).find(item => item.slides.some(slide => slide.id === id));
  if (group) {
    outlineCollapsed.delete(group.key);
    previewCollapsed.delete(group.key);
  }
  updateEditor();
  scrollSourceToSlide(id);
  const card = [...document.querySelectorAll<HTMLElement>('.preview-card')].find(item => item.dataset.slideId === id);
  card?.scrollIntoView({
    block: 'nearest',
    behavior: preferredScrollBehavior(matchMedia('(prefers-reduced-motion: reduce)').matches),
  });
}

function sectionName(slide: Slide): string {
  if (slide.section) return slide.section;
  if (slide.layout === 'blank') return 'Blank slides';
  if (slide.layout.startsWith('title-image-')) return 'Title slides';
  if (slide.body.includes('```chart')) return 'Chart slides';
  if (slide.body.includes('```mermaid') || /<Flow[\s>]/.test(slide.body)) return 'Diagram slides';
  if (slide.layout === 'image-full' || slide.layout === 'picture-text' || /<Panels[\s>]/.test(slide.body) ||
      slide.body.includes('![') || Object.values(slide.slots).some(value => value.includes('!['))) return 'Image slides';
  if (slide.body.includes('```')) return 'Code slides';
  if (!Object.keys(slide.slots).length && !slide.reveals.length &&
      /^# [^\n]+(?:\n+\S[^\n]*)?\s*$/.test(slide.body.trim())) return 'Title slides';
  return 'Content slides';
}

function groupSlides(slides: Slide[]): Array<{ key: string; name: string; slides: Slide[] }> {
  const groups: Array<{ key: string; name: string; slides: Slide[] }> = [];
  for (const slide of slides) {
    const name = sectionName(slide);
    const previous = groups.at(-1);
    if (previous?.name === name) previous.slides.push(slide);
    else groups.push({ key: slide.id, name, slides: [slide] });
  }
  return groups;
}

function sectionGroup(name: string, count: number, key: string, collapsed: Set<string>): HTMLDetailsElement {
  const group = document.createElement('details');
  group.className = 'slide-group';
  group.open = !collapsed.has(key);
  const summary = document.createElement('summary');
  summary.textContent = `${name} · ${count} ${count === 1 ? 'slide' : 'slides'}`;
  group.append(summary);
  group.addEventListener('toggle', () => {
    if (group.open) collapsed.delete(key);
    else collapsed.add(key);
  });
  return group;
}

function setOutlineHidden(hidden: boolean): void {
  outlineHidden = hidden;
  $('editor-page').dataset.outline = hidden ? 'collapsed' : 'open';
  $('outline').hidden = hidden;
  const toggle = $<HTMLButtonElement>('toggle-outline');
  toggle.setAttribute('aria-pressed', String(!hidden));
  toggle.setAttribute('aria-expanded', String(!hidden));
  const label = hidden ? 'Show slide outline' : 'Hide slide outline';
  toggle.setAttribute('aria-label', label);
  toggle.title = `${label} (Ctrl+B)`;
}

function applySplitPercent(next: number, persist = true): void {
  splitPercent = Math.round(Math.min(80, Math.max(20, next)) * 10) / 10;
  $('editor-panes').style.setProperty('--split-ratio', `${splitPercent}%`);
  $('pane-splitter').setAttribute('aria-valuenow', String(Math.round(splitPercent)));
  if (persist) {
    try { localStorage.setItem('slides-split-percent', String(splitPercent)); } catch { /* ignore */ }
  }
}

function updateOutline(): void {
  const outline = $('outline');
  outline.replaceChildren();
  const header = document.createElement('div');
  header.className = 'outline-header';
  const heading = document.createElement('h2');
  heading.textContent = 'Slide outline';
  const hideBtn = document.createElement('button');
  hideBtn.type = 'button';
  hideBtn.id = 'hide-outline';
  hideBtn.className = 'pane-icon-button';
  hideBtn.setAttribute('aria-label', 'Hide slide outline');
  hideBtn.title = 'Hide slide outline (Ctrl+B)';
  hideBtn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16"/><path d="M9 4v16m6-10-3 2 3 2"/></svg>';
  hideBtn.addEventListener('click', () => setOutlineHidden(true));
  header.append(heading, hideBtn);
  outline.append(header);
  const settings = document.createElement('button');
  settings.type = 'button';
  settings.id = 'settings-button';
  settings.textContent = 'Master settings';
  settings.addEventListener('click', () => {
    if ($('master-pane').hidden) openSettings();
    else setView(view);
  });
  outline.append(settings);
  const list = document.createElement('div');
  list.className = 'outline-slides';
  outline.append(list);
  const slides = compiled?.slides || [];
  const byId = new Map(slides.map(slide => [slide.id, slide]));
  for (const { key, name, slides: members } of groupSlides(slides)) {
    const group = sectionGroup(name, members.length, key, outlineCollapsed);
    list.append(group);
    for (const slide of members) {
      let depth = 0;
      let parent = slide.parent;
      const seen = new Set<string>();
      while (parent && byId.has(parent) && !seen.has(parent)) {
        seen.add(parent);
        depth++;
        parent = byId.get(parent)?.parent;
      }
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'outline-item';
      button.dataset.slideId = slide.id;
      if (slide.hidden) button.dataset.hidden = 'true';
      button.draggable = canEditPreview();
      button.style.paddingInlineStart = `${12 + Math.min(depth, 5) * 16}px`;
      button.textContent = `${slide.index + 1}. ${slide.title || slide.body.match(/^#{1,3}\s+(.+)$/m)?.[1] || slide.id}`;
      button.addEventListener('click', () => selectSlide(slide.id));
      button.addEventListener('dragstart', event => {
        event.dataTransfer?.setData('text/plain', slide.id);
        if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
      });
      button.addEventListener('dragover', event => {
        if (!canEditPreview()) return;
        event.preventDefault();
        if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
      });
      button.addEventListener('drop', event => {
        event.preventDefault();
        const draggedId = event.dataTransfer?.getData('text/plain');
        if (!draggedId || draggedId === slide.id) return;
        try {
          editSource(moveSlide(sourceInput.value, draggedId, { beforeSlideId: slide.id }));
          selected = draggedId;
        } catch (error) { errorNotice(error); }
      });
      group.append(button);
    }
  }
  const activeSlide = selected ? byId.get(selected) : undefined;
  if (activeSlide) {
    const siblings = slides.filter(item => item.parent === activeSlide.parent);
    const sibIdx = siblings.findIndex(item => item.id === activeSlide.id);
    const editable = canEditPreview();
    const manage = document.createElement('div');
    manage.className = 'outline-manage';
    manage.setAttribute('role', 'group');
    manage.setAttribute('aria-label', 'Selected slide actions');
    const makeManageBtn = (id: string, label: string, ariaLabel: string, disabled: boolean, onClick: () => void): HTMLButtonElement => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = id;
      btn.textContent = label;
      btn.setAttribute('aria-label', ariaLabel);
      btn.disabled = disabled;
      btn.addEventListener('click', () => {
        try { onClick(); } catch (error) { errorNotice(error); }
      });
      return btn;
    };
    const moveUpBtn = makeManageBtn('slide-move-up', 'Up', 'Move selected slide up', !editable || sibIdx <= 0, () => {
      if (!$('master-pane').hidden) setView(view);
      editSource(moveSlide(sourceInput.value, activeSlide.id, 'up'));
    });
    const moveDownBtn = makeManageBtn('slide-move-down', 'Down', 'Move selected slide down', !editable || sibIdx >= siblings.length - 1, () => {
      if (!$('master-pane').hidden) setView(view);
      editSource(moveSlide(sourceInput.value, activeSlide.id, 'down'));
    });
    const dupBtn = makeManageBtn('slide-duplicate', 'Copy', 'Duplicate selected slide', !editable, () => {
      const cloned = duplicateSlide(sourceInput.value, activeSlide.id);
      if (!$('master-pane').hidden) setView(view);
      editSource(cloned.text);
      selected = cloned.id;
      scrollSourceToOffset(cloned.start);
    });
    const hideSlideBtn = makeManageBtn(
      'slide-toggle-hide',
      activeSlide.hidden ? 'Show' : 'Hide',
      activeSlide.hidden ? 'Include slide in presentation' : 'Skip slide in presentation',
      !editable,
      () => {
        if (!$('master-pane').hidden) setView(view);
        editSource(setSlideHidden(sourceInput.value, activeSlide.id, !activeSlide.hidden));
      },
    );
    hideSlideBtn.setAttribute('aria-pressed', String(Boolean(activeSlide.hidden)));
    const delBtn = makeManageBtn('slide-delete', 'Del', 'Delete selected slide', !editable || slides.length <= 1, () => {
      const removed = deleteSlide(sourceInput.value, activeSlide.id);
      if (!$('master-pane').hidden) setView(view);
      selected = removed.nextSelectedId;
      editSource(removed.text);
    });
    manage.append(moveUpBtn, moveDownBtn, dupBtn, hideSlideBtn, delBtn);
    outline.append(manage);
  }
  const actions = document.createElement('div');
  actions.className = 'outline-actions';
  const addButton = (label: string, parent?: string): HTMLButtonElement => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'add-slide';
    const icon = document.createElement('span');
    icon.className = 'add-slide-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 6v12M6 12h12"/></svg>';
    button.append(icon, document.createTextNode(label));
    button.addEventListener('click', () => {
      try {
        const added = insertSlide(sourceInput.value, parent, parent ? undefined : selected || undefined);
        if (!$('master-pane').hidden) setView(view);
        editSource(added.text);
        selected = added.id;
        sourceInput.focus();
        scrollSourceToOffset(added.start);
      }
      catch (error) { errorNotice(error); }
    });
    return button;
  };
  actions.append(addButton('Add slide'));
  if (selected) actions.append(addButton('Add child slide', selected));
  outline.append(actions);
  syncEditorNavigation();
}

async function updatePreview(): Promise<void> {
  const list = $('preview');
  list.dataset.layout = sorterGrid ? 'grid' : 'list';
  $('toggle-sorter-grid').setAttribute('aria-pressed', String(sorterGrid));
  if (document.activeElement instanceof HTMLElement &&
      document.activeElement.closest('#preview [contenteditable="plaintext-only"]')) return;
  const openOptions = new Set([...list.querySelectorAll<HTMLDetailsElement>('.slide-options[open]')]
    .map(item => item.dataset.slideId));
  list.replaceChildren();
  const deck = compiled;
  if (!deck) {
    list.textContent = 'Fix source diagnostics to restore preview.';
    return;
  }
  for (const { key, name, slides } of groupSlides(deck.slides)) {
    const group = sectionGroup(name, slides.length, key, previewCollapsed);
    const deferred: Array<() => void> = [];
    list.append(group);
    for (const slide of slides) {
      const card = document.createElement('article');
      card.className = 'preview-card';
      card.dataset.slideId = slide.id;
      if (slide.id === selected) card.classList.add('selected');
      if (sorterGrid) {
        card.draggable = canEditPreview();
        card.addEventListener('click', () => {
          selected = slide.id;
          updateOutline();
          for (const item of list.querySelectorAll<HTMLElement>('.preview-card')) {
            item.classList.toggle('selected', item.dataset.slideId === selected);
          }
          const offset = findSlideOffset(sourceInput.value, slide.id);
          if (offset !== null) scrollSourceToOffset(offset);
        });
        card.addEventListener('dblclick', () => {
          sorterGrid = false;
          selected = slide.id;
          void updatePreview().then(() => {
            list.querySelector<HTMLElement>(`.preview-card[data-slide-id="${CSS.escape(slide.id)}"]`)
              ?.scrollIntoView({ behavior: preferredScrollBehavior(matchMedia('(prefers-reduced-motion: reduce)').matches), block: 'start' });
          });
        });
        card.addEventListener('dragstart', event => {
          if (!canEditPreview()) { event.preventDefault(); return; }
          draggedSlideId = slide.id;
          card.dataset.dragging = 'true';
          if (event.dataTransfer) {
            event.dataTransfer.effectAllowed = 'move';
            event.dataTransfer.setData('text/plain', slide.id);
          }
        });
        card.addEventListener('dragend', () => {
          draggedSlideId = '';
          delete card.dataset.dragging;
          for (const item of list.querySelectorAll<HTMLElement>('.preview-card[data-drop-side]')) {
            delete item.dataset.dropSide;
          }
        });
        card.addEventListener('dragover', event => {
          if (!canEditPreview() || !draggedSlideId || draggedSlideId === slide.id) return;
          event.preventDefault();
          const rect = card.getBoundingClientRect();
          card.dataset.dropSide = computeSorterDropSide(event.clientX, rect.left, rect.width);
          if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
        });
        card.addEventListener('dragleave', () => {
          delete card.dataset.dropSide;
        });
        card.addEventListener('drop', event => {
          event.preventDefault();
          const fromId = draggedSlideId || event.dataTransfer?.getData('text/plain') || '';
          const dropSide = card.dataset.dropSide === 'after' ? 'after'
            : card.dataset.dropSide === 'before' ? 'before'
            : undefined;
          delete card.dataset.dropSide;
          draggedSlideId = '';
          const target = resolveSorterDropTarget(fromId, slide.id, dropSide);
          if (!target) return;
          try {
            editSource(moveSlide(sourceInput.value, fromId, target));
            selected = fromId;
          } catch (error) { errorNotice(error); }
        });
      }
      const heading = document.createElement('div');
      heading.className = 'preview-heading';
      const label = document.createElement('strong');
      label.textContent = `${slide.index + 1} · ${slide.id}`;
      const type = document.createElement('span');
      type.className = 'layout-type';
      type.textContent = optionLabel(slide.layout);
      const layout = document.createElement('select');
      layout.setAttribute('aria-label', `Layout for slide ${slide.index + 1}`);
      for (const name of layouts) layout.add(new Option(optionLabel(name), name));
      layout.value = slide.layout;
      layout.disabled = !canEditPreview();
      layout.addEventListener('change', () => {
        try { editSource(setLayout(sourceInput.value, slide.id, layout.value)); }
        catch (error) { errorNotice(error); }
      });
      heading.append(label, type, layout);
      const options = document.createElement('details');
      options.className = 'slide-options';
      options.dataset.slideId = slide.id;
      options.open = openOptions.has(slide.id);
      const summary = document.createElement('summary');
      summary.textContent = 'Section and slide metadata';
      const fields = document.createElement('div');
      fields.className = 'slide-options-fields';
      const sectionLabel = document.createElement('label');
      sectionLabel.textContent = 'Section';
      const sectionInput = document.createElement('input');
      sectionInput.type = 'text';
      sectionInput.maxLength = 60;
      sectionInput.value = slide.section || '';
      sectionInput.placeholder = `Automatic: ${sectionName({ ...slide, section: undefined })}`;
      sectionInput.disabled = !canEditPreview();
      sectionInput.setAttribute('aria-label', `Section for slide ${slide.index + 1}`);
      sectionInput.addEventListener('change', () => {
        try { editSource(setSlideSection(sourceInput.value, slide.id, sectionInput.value || undefined)); }
        catch (error) { errorNotice(error); }
      });
      sectionLabel.append(sectionInput);
      fields.append(sectionLabel);
      const hideTitleLabel = document.createElement('label');
      hideTitleLabel.className = 'slide-option-toggle';
      const hideTitleInput = document.createElement('input');
      hideTitleInput.type = 'checkbox';
      hideTitleInput.checked = slide.hideTitle === true;
      hideTitleInput.disabled = !canEditPreview();
      hideTitleInput.setAttribute('aria-label', `Hide title on slide ${slide.index + 1}`);
      hideTitleInput.addEventListener('change', () => {
        try { editSource(setSlideHideTitle(sourceInput.value, slide.id, hideTitleInput.checked)); }
        catch (error) { errorNotice(error); }
      });
      hideTitleLabel.append(hideTitleInput, document.createTextNode('Hide slide title'));
      fields.append(hideTitleLabel);
      const hiddenSlideLabel = document.createElement('label');
      hiddenSlideLabel.className = 'slide-option-toggle';
      const hiddenSlideInput = document.createElement('input');
      hiddenSlideInput.type = 'checkbox';
      hiddenSlideInput.checked = slide.hidden === true;
      hiddenSlideInput.disabled = !canEditPreview();
      hiddenSlideInput.setAttribute('aria-label', `Skip slide ${slide.index + 1} when presenting`);
      hiddenSlideInput.addEventListener('change', () => {
        try { editSource(setSlideHidden(sourceInput.value, slide.id, hiddenSlideInput.checked)); }
        catch (error) { errorNotice(error); }
      });
      hiddenSlideLabel.append(hiddenSlideInput, document.createTextNode('Skip slide when presenting'));
      fields.append(hiddenSlideLabel);
      const slideThemeLabel = document.createElement('label');
      slideThemeLabel.textContent = 'Slide Theme';
      const slideThemeSelect = document.createElement('select');
      slideThemeSelect.setAttribute('aria-label', `Theme override for slide ${slide.index + 1}`);
      slideThemeSelect.add(new Option('Inherit deck theme', ''));
      for (const name of themeNames) slideThemeSelect.add(new Option(optionLabel(name), name));
      slideThemeSelect.value = slide.theme || '';
      slideThemeSelect.disabled = !canEditPreview();
      slideThemeSelect.addEventListener('change', () => {
        try { editSource(setSlideTheme(sourceInput.value, slide.id, slideThemeSelect.value || undefined)); }
        catch (error) { errorNotice(error); }
      });
      slideThemeLabel.append(slideThemeSelect);
      fields.append(slideThemeLabel);
      const slideBgLabel = document.createElement('label');
      slideBgLabel.textContent = 'Background';
      const slideBgSelect = document.createElement('select');
      slideBgSelect.setAttribute('aria-label', `Background override for slide ${slide.index + 1}`);
      slideBgSelect.add(new Option('Inherit master background', ''));
      for (const style of backgroundStyles) slideBgSelect.add(new Option(optionLabel(style), style));
      slideBgSelect.value = slide.background || '';
      slideBgSelect.disabled = !canEditPreview();
      slideBgSelect.addEventListener('change', () => {
        try { editSource(setSlideBackground(sourceInput.value, slide.id, slideBgSelect.value || undefined)); }
        catch (error) { errorNotice(error); }
      });
      slideBgLabel.append(slideBgSelect);
      fields.append(slideBgLabel);
      const slideBgImgLabel = document.createElement('label');
      slideBgImgLabel.textContent = 'Background image';
      const slideBgImgInput = document.createElement('input');
      slideBgImgInput.type = 'text';
      slideBgImgInput.placeholder = 'assets/photo.png or none';
      slideBgImgInput.value = slide.backgroundImage || '';
      slideBgImgInput.disabled = !canEditPreview();
      slideBgImgInput.setAttribute('aria-label', `Background image for slide ${slide.index + 1}`);
      slideBgImgInput.addEventListener('change', () => {
        try { editSource(setSlideBackgroundImage(sourceInput.value, slide.id, slideBgImgInput.value.trim() || undefined)); }
        catch (error) { errorNotice(error); }
      });
      slideBgImgLabel.append(slideBgImgInput);
      fields.append(slideBgImgLabel);
      const slideTransitionLabel = document.createElement('label');
      slideTransitionLabel.textContent = 'Transition';
      const slideTransitionSelect = document.createElement('select');
      slideTransitionSelect.setAttribute('aria-label', `Transition override for slide ${slide.index + 1}`);
      slideTransitionSelect.add(new Option('Inherit master transition', ''));
      for (const preset of transitionPresets) slideTransitionSelect.add(new Option(optionLabel(preset), preset));
      slideTransitionSelect.value = slide.transition || '';
      slideTransitionSelect.disabled = !canEditPreview();
      slideTransitionSelect.addEventListener('change', () => {
        try { editSource(setSlideTransition(sourceInput.value, slide.id, slideTransitionSelect.value || undefined)); }
        catch (error) { errorNotice(error); }
      });
      slideTransitionLabel.append(slideTransitionSelect);
      fields.append(slideTransitionLabel);
      const slideDirLabel = document.createElement('label');
      slideDirLabel.textContent = 'Direction';
      const slideDirSelect = document.createElement('select');
      slideDirSelect.setAttribute('aria-label', `Text direction override for slide ${slide.index + 1}`);
      slideDirSelect.add(new Option('Inherit master direction', ''));
      for (const dir of textDirections) slideDirSelect.add(new Option(dir.toUpperCase(), dir));
      slideDirSelect.value = slide.dir || '';
      slideDirSelect.disabled = !canEditPreview();
      slideDirSelect.addEventListener('change', () => {
        try { editSource(setSlideDir(sourceInput.value, slide.id, slideDirSelect.value || undefined)); }
        catch (error) { errorNotice(error); }
      });
      slideDirLabel.append(slideDirSelect);
      fields.append(slideDirLabel);
      for (const [spacingKey, spacingTitle, spacingPlaceholder] of [
        ['lineHeight', 'Line height', '1.42'],
        ['paragraphGap', 'Paragraph gap (em)', '0.6'],
        ['letterSpacing', 'Letter spacing (em)', '0'],
      ] as ReadonlyArray<[TypographySpacingKey, string, string]>) {
        const spec = typographySpacingSpecs[spacingKey];
        const spacingLabel = document.createElement('label');
        spacingLabel.textContent = spacingTitle;
        const spacingInput = document.createElement('input');
        spacingInput.type = 'number';
        spacingInput.step = spacingKey === 'letterSpacing' ? '0.01' : '0.05';
        spacingInput.min = String(spec.min);
        spacingInput.max = String(spec.max);
        spacingInput.placeholder = `Inherit (${spacingPlaceholder})`;
        spacingInput.value = slide[spacingKey] !== undefined ? String(slide[spacingKey]) : '';
        spacingInput.disabled = !canEditPreview();
        spacingInput.setAttribute('aria-label', `${spacingTitle} override for slide ${slide.index + 1}`);
        spacingInput.addEventListener('change', () => {
          try {
            const raw = spacingInput.value.trim();
            editSource(setSlideSpacing(sourceInput.value, slide.id, spacingKey, raw ? Number(raw) : undefined));
          } catch (error) { errorNotice(error); }
        });
        spacingLabel.append(spacingInput);
        fields.append(spacingLabel);
      }
      for (const position of metadataPositions) {
        const field = `metadata${position}` as MetadataKey;
        const fieldLabel = document.createElement('label');
        fieldLabel.textContent = position.replace(/(Top|Bottom)(Left|Center|Right)/, '$1 $2');
        const select = document.createElement('select');
        select.setAttribute('aria-label', `Slide ${slide.index + 1} ${position.replace(/([a-z])([A-Z])/, '$1-$2').toLowerCase()} metadata override`);
        select.add(new Option('Inherit master setting', ''));
        for (const value of metadataValues) select.add(new Option(optionLabel(value), value));
        select.value = slide.metadata?.[field] || '';
        select.disabled = !canEditPreview();
        select.addEventListener('change', () => {
          try { editSource(setSlideMetadata(sourceInput.value, slide.id, field, select.value || undefined)); }
          catch (error) { errorNotice(error); }
        });
        fieldLabel.append(select);
        fields.append(fieldLabel);
      }
      options.append(summary, fields);
      const commentDrawer = document.createElement('details');
      commentDrawer.className = 'slide-comments-drawer';
      commentDrawer.dataset.slideId = slide.id;
      const slideComments = slide.comments ?? [];
      const openCount = slideComments.filter(c => !c.resolved).length;
      const commentSummary = document.createElement('summary');
      commentSummary.textContent = slideComments.length
        ? `Review comments (${openCount} open / ${slideComments.length} total)`
        : 'Review comments';
      const commentBody = document.createElement('div');
      commentBody.className = 'slide-comments-body';
      slideComments.forEach((item, cIdx) => {
        const row = document.createElement('div');
        row.className = 'slide-comment-item';
        if (item.resolved) row.dataset.resolved = 'true';
        const textSpan = document.createElement('span');
        textSpan.textContent = item.author ? `${item.author}: ${item.text}` : item.text;
        const resolveBtn = document.createElement('button');
        resolveBtn.type = 'button';
        resolveBtn.textContent = item.resolved ? 'Reopen' : 'Resolve';
        resolveBtn.disabled = !canEditPreview();
        resolveBtn.addEventListener('click', () => {
          try { editSource(toggleSlideCommentResolved(sourceInput.value, slide.id, cIdx)); }
          catch (error) { errorNotice(error); }
        });
        row.append(textSpan, resolveBtn);
        commentBody.append(row);
      });
      const addCommentRow = document.createElement('div');
      addCommentRow.className = 'slide-comment-form';
      const commentInput = document.createElement('input');
      commentInput.type = 'text';
      commentInput.maxLength = 300;
      commentInput.placeholder = 'Add review comment…';
      commentInput.disabled = !canEditPreview();
      commentInput.setAttribute('aria-label', `Add review comment on slide ${slide.index + 1}`);
      const addCommentBtn = document.createElement('button');
      addCommentBtn.type = 'button';
      addCommentBtn.textContent = 'Comment';
      addCommentBtn.disabled = !canEditPreview();
      const submitSlideComment = () => {
        const val = commentInput.value.trim();
        if (!val) return;
        try {
          editSource(appendSlideComment(sourceInput.value, slide.id, val));
          commentInput.value = '';
        } catch (error) { errorNotice(error); }
      };
      addCommentBtn.addEventListener('click', submitSlideComment);
      commentInput.addEventListener('keydown', ev => {
        if (ev.key === 'Enter') { ev.preventDefault(); submitSlideComment(); }
      });
      addCommentRow.append(commentInput, addCommentBtn);
      commentBody.append(addCommentRow);
      commentDrawer.append(commentSummary, commentBody);
      const stage = document.createElement('div');
      stage.className = 'stage preview-stage';
      stage.addEventListener('click', () => { selected = slide.id; updateOutline(); });
      card.append(heading, options, commentDrawer, stage);
      group.append(card);
      const draw = () => {
        if (stage.dataset.rendered) return;
        stage.dataset.rendered = 'true';
        void renderStage(stage, deck, slide, slide.reveals.length).then(() => {
          if (!card.isConnected || compiled !== deck || !canEditPreview()) return;
          const sourceBlocks = editableBlocks(sourceInput.value, slide.id, slide.body);
          const rendered = stage.querySelector('.slide-content > .slide-markdown');
          if (!rendered?.classList.contains('slide-markdown')) return;
          const domByKey = new Map<string, HTMLElement[]>();
          const addTarget = (kind: string, el: HTMLElement): void => {
            const key = `${kind}:${el.textContent || ''}`;
            domByKey.set(key, [...domByKey.get(key) || [], el]);
          };
          for (const element of rendered.children) {
            if (element instanceof HTMLParagraphElement) addTarget('paragraph', element);
            else if (element instanceof HTMLHeadingElement && /^H[1-3]$/.test(element.tagName)) addTarget('heading', element);
            else if (element instanceof HTMLUListElement || element instanceof HTMLOListElement) {
              for (const li of element.children) {
                if (li instanceof HTMLLIElement && !li.querySelector('ul, ol')) addTarget('list-item', li);
              }
            }
          }
          const blocksByKey = new Map<string, typeof sourceBlocks>();
          for (const block of sourceBlocks) {
            const key = `${block.kind}:${block.display}`;
            blocksByKey.set(key, [...blocksByKey.get(key) || [], block]);
          }
          for (const [key, blocks] of blocksByKey) {
            const matches = domByKey.get(key);
            if (!matches || matches.length !== blocks.length) continue;
            matches.forEach((targetEl, index) => {
              const block = blocks[index];
              if (block.kind === 'paragraph') {
                targetEl.contentEditable = 'plaintext-only';
                targetEl.setAttribute('role', 'textbox');
                targetEl.setAttribute('aria-label', `Edit plain text on slide ${slide.index + 1}, block ${sourceBlocks.indexOf(block) + 1}`);
                targetEl.setAttribute('aria-multiline', 'false');
                targetEl.title = 'Click to edit this plain-text paragraph';
              } else {
                targetEl.dataset.inlineEditable = block.kind;
                targetEl.tabIndex = 0;
                targetEl.title = `Click or press Enter to edit this ${block.kind === 'heading' ? 'heading' : 'list item'}`;
                const activateEdit = (): void => {
                  if (!canEditPreview() || targetEl.contentEditable === 'plaintext-only') return;
                  targetEl.contentEditable = 'plaintext-only';
                  targetEl.focus();
                };
                targetEl.addEventListener('click', activateEdit);
                targetEl.addEventListener('keydown', ev => {
                  if (targetEl.contentEditable !== 'plaintext-only' && ev.key === 'Enter') {
                    ev.preventDefault();
                    activateEdit();
                  }
                });
              }
              let canceled = false;
              targetEl.addEventListener('keydown', event => {
                if (targetEl.contentEditable !== 'plaintext-only') return;
                if (event.key === 'Escape') { canceled = true; targetEl.textContent = block.display; targetEl.blur(); }
                if (event.key === 'Enter') { event.preventDefault(); targetEl.blur(); }
                event.stopPropagation();
              });
              targetEl.addEventListener('blur', () => {
                const editedText = targetEl.textContent || '';
                if (block.kind !== 'paragraph') targetEl.removeAttribute('contenteditable');
                if (canceled) { canceled = false; return; }
                if (editedText === block.display) return;
                if (!canEditPreview() || sourceInput.value.slice(block.start, block.end) !== block.text) {
                  notify('Preview changed while editing; draft was not modified.');
                  return;
                }
                try { editSource(replaceEditableBlock(sourceInput.value, block, editedText)); }
                catch (error) { targetEl.textContent = block.display; errorNotice(error); }
              });
            });
          }
        }).catch(errorNotice);
      };
      deferred.push(draw);
      if (group.open) draw();
    }
    group.addEventListener('toggle', () => { if (group.open) deferred.forEach(draw => draw()); });
  }
}

function canEditPreview(): boolean { return !conflicted && !!compiled && validText === sourceInput.value; }
function updateEditor(): void {
  updateOutline();
  void updatePreview();
  const theme = $<HTMLSelectElement>('theme');
  theme.value = compiled?.theme || 'signal';
  const invalid = !compiled || !compiled.slides.length || !canEditPreview();
  $('present').toggleAttribute('disabled', invalid);
  for (const id of ['export-pdf', 'export-html', 'export-png', 'export-jpg', 'export-svg', 'export-webm', 'export-gif']) {
    $(id).toggleAttribute('disabled', invalid);
  }
  $('preview-label').textContent = sorterGrid
    ? (canEditPreview() ? 'Click to select · Drag to reorder · Double-click to open' : 'Sorter paused until source is valid')
    : canEditPreview()
      ? 'Plain-text paragraphs can be edited here'
      : 'Preview edits paused until source is valid and current';
}
function updateHistoryButtons(): void {
  $<HTMLButtonElement>('editor-undo').disabled = !canUndo(editorHistory);
  $<HTMLButtonElement>('editor-redo').disabled = !canRedo(editorHistory);
}
function applyEditorHistory(direction: 'undo' | 'redo'): void {
  clearTimeout(historyDebounce);
  if (sourceInput.value !== editorHistory.present) {
    editorHistory = pushHistory(editorHistory, sourceInput.value);
  }
  const nextState = direction === 'undo' ? undoHistory(editorHistory) : redoHistory(editorHistory);
  if (nextState === editorHistory) {
    updateHistoryButtons();
    return;
  }
  editorHistory = nextState;
  updateHistoryButtons();
  applyingHistory = true;
  try {
    sourceInput.value = editorHistory.present;
    sourceInput.dispatchEvent(new Event('input', { bubbles: true }));
  } finally {
    applyingHistory = false;
  }
}
function editSource(value: string): void {
  if (value === sourceInput.value) return;
  clearTimeout(historyDebounce);
  if (sourceInput.value !== editorHistory.present) {
    editorHistory = pushHistory(editorHistory, sourceInput.value);
  }
  editorHistory = pushHistory(editorHistory, value);
  updateHistoryButtons();
  applyingHistory = true;
  try {
    sourceInput.value = value;
    sourceInput.dispatchEvent(new Event('input', { bubbles: true }));
  } finally {
    applyingHistory = false;
  }
}
function scheduleCompile(): void {
  const generation = ++compileGeneration;
  validText = '';
  for (const paragraph of $('preview').querySelectorAll<HTMLElement>('[contenteditable="plaintext-only"]')) {
    paragraph.removeAttribute('contenteditable');
    paragraph.removeAttribute('role');
    paragraph.removeAttribute('aria-label');
    paragraph.removeAttribute('aria-multiline');
    paragraph.removeAttribute('title');
  }
  $('preview-label').textContent = 'Preview edits paused until source is valid and current';
  status('Compiling draft…', true);
  $('present').setAttribute('disabled', '');
  for (const id of ['export-pdf', 'export-html', 'export-png', 'export-jpg', 'export-svg', 'export-webm', 'export-gif']) {
    $(id).setAttribute('disabled', '');
  }
  clearTimeout(compileTimer);
  compileTimer = setTimeout(async () => {
    const draft = sourceInput.value;
    try {
      const result = await request<{ deck: Deck | null; diagnostics: Diagnostic[] }>('/api/compile', 'POST', { text: draft, deckId });
      if (generation !== compileGeneration || draft !== sourceInput.value || page !== 'editor') return;
      updateDiagnostics(result.diagnostics);
      if (result.deck && !result.diagnostics.some(item => item.severity === 'error')) {
        compiled = result.deck;
        validText = draft;
        if (!compiled.slides.some(slide => slide.id === selected)) selected = compiled.order[0] || compiled.slides[0]?.id || '';
        text('page-title', compiled.title);
        status(isDirty() ? 'Unsaved draft' : 'Saved');
      } else {
        status('Invalid source — showing last valid preview; edits disabled', true);
      }
      updateEditor();
      if (!$('master-pane').hidden) openSettings();
    } catch (error) {
      if (generation !== compileGeneration) return;
      updateEditor();
      status(`Compile failed: ${message(error)}`, true);
    }
  }, 250);
}
async function save(): Promise<boolean> {
  if (saving) {
    if (!await saving) return false;
    return isDirty() ? save() : true;
  }
  if (!isDirty()) return true;
  if (conflicted) { dialog('conflict-dialog').showModal(); return false; }
  const draft = sourceInput.value;
  const baseRevision = revision;
  status('Saving…');
  saving = (async () => {
    try {
      const result = await request<{ revision: string; deck: Deck | null; diagnostics: Diagnostic[] }>(
        `/api/decks/${encodeURIComponent(deckId)}`, 'PUT',
        { baseRevision, text: draft.replace(/\r?\n/g, sourceNewline) });
      revision = result.revision;
      savedText = draft;
      if (sourceInput.value === draft) {
        if (result.deck) compiled = result.deck;
        validText = result.deck ? draft : '';
        updateDiagnostics(result.diagnostics);
        updateEditor();
      }
      status(result.deck ? (isDirty() ? 'Unsaved changes' : 'Saved') : 'Saved invalid source — showing last valid preview', !result.deck);
      return true;
    } catch (error) {
      const details = error instanceof ApiError && error.data && typeof error.data === 'object' && 'details' in error.data
        ? error.data.details : null;
      if (error instanceof ApiError && error.status === 409 && details && typeof details === 'object' &&
        'diskRevision' in details && typeof details.diskRevision === 'string' &&
        'diskText' in details && typeof details.diskText === 'string') {
        const body = { diskRevision: details.diskRevision, diskText: details.diskText, draftText: sourceInput.value };
        diskConflict = body;
        conflicted = true;
        $<HTMLTextAreaElement>('disk-text').value = body.diskText;
        $<HTMLTextAreaElement>('draft-text').value = sourceInput.value;
        dialog('conflict-dialog').showModal();
        status('Disk conflict — draft retained', true);
      } else status(`Save failed — draft retained: ${message(error)}`, true);
      return false;
    } finally {
      saving = undefined;
      updateSaveButton();
    }
  })();
  updateSaveButton();
  return saving;
}
function scheduleSave(): void {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { if (page === 'editor' && !conflicted) void save(); }, 1500);
}

const masterSections = ['Theme', 'Heading', 'Body', 'Code', 'Placements', 'Margins', 'Padding', 'Document'] as const;
let selectedMasterSample = 4;
type MasterField = {
  section: typeof masterSections[number]; name: string; label: string;
  type: 'color' | 'text' | 'font' | 'number' | 'decimal' | 'select'; fallback?: string; min?: number; max?: number; step?: string; placeholder?: string;
};
type LocalFontWindow = Window & { queryLocalFonts?: () => Promise<Array<{ family: string }>> };
let installedFontFamilies: string[] | null = null;
function fontOptions(select: HTMLSelectElement, current: string, code: boolean): void {
  select.replaceChildren();
  select.add(new Option(code ? 'System monospace (default)' : 'System font (default)', ''));
  for (const family of installedFontFamilies ?? []) select.add(new Option(family, family));
  if (current && ![...select.options].some(option => option.value === current)) {
    select.add(new Option(`${current} (saved font)`, current));
  }
  select.value = current;
}
const masterFields: MasterField[] = [
  { section: 'Theme', name: 'theme', label: 'Theme', type: 'select' },
  { section: 'Theme', name: 'surface', label: 'Surface', type: 'color' },
  { section: 'Theme', name: 'text', label: 'Text color', type: 'color' },
  { section: 'Theme', name: 'accent', label: 'Accent', type: 'color' },
  { section: 'Theme', name: 'muted', label: 'Muted text', type: 'color' },
  { section: 'Theme', name: 'aspectRatio', label: 'Slide size', type: 'select', fallback: '16:9' },
  { section: 'Theme', name: 'transition', label: 'Slide transition', type: 'select', fallback: 'none' },
  { section: 'Theme', name: 'background', label: 'Background style', type: 'select', fallback: 'solid' },
  { section: 'Theme', name: 'backgroundImage', label: 'Background image', type: 'text' },
  { section: 'Heading', name: 'headingPlacement', label: 'Heading placement', type: 'select', fallback: 'left' },
  { section: 'Heading', name: 'headingFont', label: 'Heading font', type: 'font' },
  { section: 'Heading', name: 'headingFontFile', label: 'Embedded heading asset', type: 'text' },
  { section: 'Heading', name: 'headingSize', label: 'Heading size', type: 'number', min: 12, max: 120, fallback: '80' },
  { section: 'Body', name: 'bodyFont', label: 'Body font', type: 'font' },
  { section: 'Body', name: 'bodyFontFile', label: 'Embedded body asset', type: 'text' },
  { section: 'Body', name: 'bodySize', label: 'Body size', type: 'number', min: 12, max: 120, fallback: '32' },
  { section: 'Body', name: 'dir', label: 'Text direction', type: 'select', fallback: 'ltr' },
  { section: 'Body', name: 'lineHeight', label: 'Line height', type: 'decimal', min: 1, max: 2.4, step: '0.05', placeholder: '1.42' },
  { section: 'Body', name: 'paragraphGap', label: 'Paragraph gap (em)', type: 'decimal', min: 0, max: 3, step: '0.05', placeholder: 'Default' },
  { section: 'Body', name: 'letterSpacing', label: 'Letter spacing (em)', type: 'decimal', min: -0.1, max: 0.3, step: '0.01', placeholder: '0' },
  { section: 'Code', name: 'codeFont', label: 'Code font', type: 'font' },
  { section: 'Code', name: 'codeFontFile', label: 'Embedded code asset', type: 'text' },
  { section: 'Code', name: 'codeSize', label: 'Code size', type: 'number', min: 12, max: 120, fallback: '32' },
  { section: 'Placements', name: 'footer', label: 'Footer text', type: 'text' },
  { section: 'Placements', name: 'logo', label: 'Logo text', type: 'text' },
  ...(['TopLeft', 'TopCenter', 'TopRight', 'BottomLeft', 'BottomCenter', 'BottomRight'] as const)
    .map(position => ({
      section: 'Placements' as const, name: `metadata${position}`, label: position.replace(/(Top|Bottom)(Left|Center|Right)/, '$1 $2'),
      type: 'select' as const
    })),
  ...(['Top', 'Right', 'Bottom', 'Left'] as const).flatMap(direction => [
    { section: 'Margins' as const, name: `margin${direction}`, label: `${direction} margin (%)`, type: 'number' as const, min: 0, max: 20, fallback: '5' },
    { section: 'Padding' as const, name: `padding${direction}`, label: `${direction} padding (%)`, type: 'number' as const, min: 0, max: 20, fallback: '0' }
  ]),
];
function openSettings(): void {
  $('editor-panes').hidden = true;
  $('master-pane').hidden = false;
  syncEditorNavigation();
  const fields = $('settings-fields');
  fields.replaceChildren();
  const sections = new Map(masterSections.map(section => {
    const fieldset = document.createElement('fieldset');
    fieldset.className = 'settings-section';
    const legend = document.createElement('legend');
    legend.textContent = section;
    fieldset.append(legend);
    fields.append(fieldset);
    return [section, fieldset] as const;
  }));
  const master = compiled?.master || {};
  const preset = themePresets[compiled?.theme || 'signal'] || themePresets.signal;
  const fontSelects = new Map<string, HTMLSelectElement>();
  for (const field of masterFields) {
    const label = document.createElement('label');
    label.textContent = field.label;
    const input = ['select', 'number', 'font'].includes(field.type)
      ? document.createElement('select') : document.createElement('input');
    const current = String(master[field.name] ?? (
      field.name === 'theme' ? compiled?.theme || 'signal'
        : field.name === 'metadataBottomLeft' && master.footer &&
          !Object.entries(master).some(([key, value]) => key.startsWith('metadata') && value === 'footer') ? 'footer'
          : field.name === 'metadataBottomRight' && master.footerNumber &&
            !Object.entries(master).some(([key, value]) => key.startsWith('metadata') && value === 'slideNumber') ? 'slideNumber'
            : preset[field.name] ?? field.fallback ?? (field.type === 'select' ? 'none' : '')));
    if (input instanceof HTMLSelectElement) {
      if (field.type === 'font') {
        fontOptions(input, current, field.name === 'codeFont');
        fontSelects.set(field.name, input);
      } else if (field.type === 'number') {
        for (let number = field.min!; number <= field.max!; number++) {
          input.add(new Option(String(number), String(number)));
        }
        if (current && ![...input.options].some(option => option.value === current)) {
          input.add(new Option(`${current} (saved value)`, current));
        }
      } else {
        const options = field.name === 'theme' ? themeNames.map(name => [name, name])
          : field.name === 'aspectRatio' ? aspectRatios.map(ratio => [ratio, aspectRatioSpecs[ratio].label])
          : field.name === 'transition' ? transitionPresets.map(preset => [preset, preset])
          : field.name === 'dir' ? [['ltr', 'LTR (Left to Right)'], ['rtl', 'RTL (Right to Left)'], ['auto', 'Auto (BiDi)']]
          : field.name === 'background' ? backgroundStyles.map(style => [style, style])
          : field.name === 'headingPlacement' ? [['left', 'Left'], ['center', 'Center'], ['right', 'Right']]
          : [
            ['none', 'None'], ['slideNumber', 'Slide number / total'], ['deckTitle', 'Presentation title'],
            ['slideTitle', 'Slide title'], ['footer', 'Footer text'], ['logo', 'Logo text']
          ];
        for (const [name, caption] of options) input.add(new Option(optionLabel(caption), name));
      }
    }
    if (input instanceof HTMLInputElement) {
      input.type = field.type === 'decimal' ? 'number' : field.type;
      if (field.type === 'decimal') {
        if (field.min !== undefined) input.min = String(field.min);
        if (field.max !== undefined) input.max = String(field.max);
        if (field.step) input.step = field.step;
        if (field.placeholder) input.placeholder = field.placeholder;
      }
    }
    input.value = current;
    input.addEventListener('change', () => {
      try {
        if (field.type === 'decimal') {
          const trimmed = input.value.trim();
          if (!trimmed) {
            editSource(setMaster(sourceInput.value, field.name, undefined));
            return;
          }
          const num = Number(trimmed);
          if (!Number.isFinite(num) || num < field.min! || num > field.max!) {
            throw new Error(`${field.label} must be between ${field.min} and ${field.max}.`);
          }
          editSource(setMaster(sourceInput.value, field.name, num));
          return;
        }
        const value = field.type === 'number' ? Number(input.value) : input.value;
        if (field.type === 'number' && (!input.value.trim() || !Number.isFinite(value as number) ||
          Number(value) < field.min! || Number(value) > field.max!)) {
          throw new Error(`${field.label} must be between ${field.min} and ${field.max}.`);
        }
        if (field.type === 'font' && input.value && !validFontFamily(input.value)) {
          throw new Error(`${field.label} is not a valid font family.`);
        }
        editSource(field.name === 'theme' ? setTheme(sourceInput.value, String(value))
          : setMaster(sourceInput.value, field.name, (field.type === 'font' || field.type === 'text') && !String(value).trim() ? undefined : value));
      } catch (error) { errorNotice(error); }
    });
    label.append(input);
    sections.get(field.section)!.append(label);
  }
  const fontPicker = document.createElement('div');
  fontPicker.className = 'font-picker';
  const browseFonts = document.createElement('button');
  browseFonts.type = 'button';
  browseFonts.textContent = 'Browse installed fonts';
  const fontStatus = document.createElement('p');
  fontStatus.setAttribute('role', 'status');
  const fontWindow = window as LocalFontWindow;
  if (!fontWindow.queryLocalFonts) {
    browseFonts.disabled = true;
    fontStatus.textContent = 'This browser cannot list installed fonts. System defaults and saved fonts remain available.';
  } else {
    fontStatus.textContent = installedFontFamilies
      ? `${installedFontFamilies.length} installed font families available.`
      : 'Choose Browse to allow access to installed fonts for the heading, body, and code lists.';
    const loadFonts = async () => {
      browseFonts.disabled = true;
      try {
        const families = [...new Set((await fontWindow.queryLocalFonts!())
          .map(font => font.family).filter(validFontFamily))].sort((a, b) => a.localeCompare(b));
        if (!families.length) throw new Error('No installed font families were shared by the browser.');
        installedFontFamilies = families;
        if (!browseFonts.isConnected) return;
        for (const [name, select] of fontSelects) fontOptions(select, select.value, name === 'codeFont');
        fontStatus.textContent = `${families.length} installed font families available.`;
      } catch (error) {
        if (browseFonts.isConnected) fontStatus.textContent = `Unable to list installed fonts: ${message(error)}`;
      } finally { browseFonts.disabled = false; }
    };
    browseFonts.addEventListener('click', loadFonts);
    // Permission persists per origin, but the list does not survive reloads; refill it without another click.
    if (!installedFontFamilies) navigator.permissions?.query({ name: 'local-fonts' as PermissionName })
      .then(status => { if (status.state === 'granted' && browseFonts.isConnected) void loadFonts(); }, () => {});
  }
  fontPicker.append(browseFonts, fontStatus);
  sections.get('Heading')!.append(fontPicker);
  const docMeta = compiled?.docMeta;
  const docFields: ReadonlyArray<{ field: DocumentMetaField; label: string; placeholder: string; current: string }> = [
    { field: 'author', label: 'Author', placeholder: 'Presenter or team', current: docMeta?.author ?? '' },
    { field: 'date', label: 'Date', placeholder: 'YYYY-MM-DD', current: docMeta?.date ?? '' },
    { field: 'description', label: 'Description', placeholder: 'Short deck summary', current: docMeta?.description ?? '' },
    { field: 'tags', label: 'Tags', placeholder: 'comma, separated, tags', current: docMeta?.tags?.join(', ') ?? '' },
  ];
  for (const item of docFields) {
    const label = document.createElement('label');
    label.textContent = item.label;
    const input = document.createElement('input');
    input.type = 'text';
    input.placeholder = item.placeholder;
    input.value = item.current;
    input.addEventListener('change', () => {
      try {
        editSource(setDocumentMeta(sourceInput.value, item.field, input.value || undefined));
      } catch (error) { errorNotice(error); }
    });
    label.append(input);
    sections.get('Document')!.append(label);
  }
  const preview = $('master-preview');
  preview.replaceChildren();
  const heading = document.createElement('h2');
  heading.textContent = 'Live layout samples';
  const caption = document.createElement('p');
  caption.textContent = 'Select a sample to see how master settings affect it. Samples do not change your deck.';
  preview.append(heading, caption);
  if (!compiled) {
    preview.append(document.createTextNode('Fix source diagnostics to see the preview.'));
    return;
  }
  const stage: Stage = { title: compiled.title, theme: compiled.theme, master, slides: masterSamples.map(sample => sample.slide) };
  const area = document.createElement('div');
  area.className = 'master-preview-body';
  const viewer = document.createElement('section');
  viewer.className = 'sample-viewer';
  viewer.setAttribute('aria-label', 'Selected layout sample');
  const list = document.createElement('nav');
  list.className = 'sample-list';
  list.setAttribute('aria-label', 'Sample slide layouts');
  let currentSection = '';
  let section: HTMLDetailsElement | undefined;
  const buttons = masterSamples.map(({ section: category, title }, index) => {
    if (category !== currentSection) {
      currentSection = category;
      const count = masterSamples.filter((sample, position) => position >= index && sample.section === category).length;
      section = sectionGroup(category, count, `sample-${index}`, new Set());
      list.append(section);
    }
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = `${index + 1}. ${title}`;
    button.addEventListener('click', () => selectSample(index));
    section!.append(button);
    return button;
  });
  const selectSample = (index: number): void => {
    selectedMasterSample = index;
    const { title: sampleTitle, slide } = masterSamples[index];
    const title = document.createElement('h3');
    title.textContent = sampleTitle;
    const layout = document.createElement('span');
    layout.className = 'layout-type';
    layout.textContent = optionLabel(slide.layout);
    const surface = document.createElement('div');
    surface.className = 'stage';
    const insertBtn = document.createElement('button');
    insertBtn.type = 'button';
    insertBtn.id = 'insert-sample';
    insertBtn.className = 'insert-sample-btn';
    insertBtn.textContent = 'Insert sample into deck';
    insertBtn.disabled = !canEditPreview();
    insertBtn.addEventListener('click', () => {
      try {
        const added = insertSampleSlide(sourceInput.value, slide, selected || undefined);
        setView(view);
        selected = added.id;
        editSource(added.text);
        scrollSourceToOffset(added.start);
        notify(`Inserted "${sampleTitle}" slide.`);
      } catch (error) { errorNotice(error); }
    });
    viewer.replaceChildren(title, layout, surface, insertBtn);
    buttons.forEach((button, position) => button.setAttribute('aria-current', String(position === index)));
    void renderStage(surface, stage, slide, 0).catch(errorNotice);
  };
  area.append(viewer, list);
  preview.append(area);
  selectSample(selectedMasterSample);
}

function currentSlide(snapshot: Snapshot): Slide | undefined {
  return snapshot.stage.slides.find(slide => slide.id === snapshot.slideId);
}
function drawPresenter(): void {
  if (!session || page !== 'presentation') return;
  const snapshot = session.snapshot;
  rehearsalState = transitionRehearsalSlide(rehearsalState, snapshot.slideId, Date.now());
  const stepKey = `${session.sessionId}:${snapshot.slideId}:${snapshot.step}`;
  if (stepKey !== lastAutoStepKey) {
    lastAutoStepKey = stepKey;
    slideEnteredAt = Date.now();
  }
  $('kiosk-auto').setAttribute('aria-pressed', String(autoAdvanceEnabled));
  const slide = currentSlide(snapshot);
  void drawStage(snapshot, $('stage'), $<SVGSVGElement>('ink'), $('stage-mode'), $('stage-frame')).catch(errorNotice);
  const slides = snapshot.stage.slides;
  const index = slides.findIndex(item => item.id === snapshot.slideId);
  text('slide-progress', `Slide ${index + 1} / ${slides.length}`);
  text('reveal-progress', slide?.reveals.length ? `Reveal ${snapshot.step} / ${slide.reveals.length}` : 'No reveals');
  drawTimer();
  $('previous').toggleAttribute('disabled', index <= 0 && snapshot.step === 0);
  $('next').toggleAttribute('disabled', index >= slides.length - 1 && snapshot.step >= (slide?.reveals.length || 0));
  const nextSlide = snapshot.step < (slide?.reveals.length || 0) ? slide : slides[index + 1];
  const nextStep = snapshot.step < (slide?.reveals.length || 0) ? snapshot.step + 1 : 0;
  const nextLabel = snapshot.step < (slide?.reveals.length || 0)
    ? `Next reveal (${snapshot.step + 1} / ${slide!.reveals.length}) on ${slide?.id}`
    : slides[index + 1]
      ? `${index + 2}. ${slides[index + 1].title || slides[index + 1].body.match(/^#{1,3}\s+(.+)$/m)?.[1] || slides[index + 1].id}`
      : 'End of deck';
  const upNext = $('up-next');
  const nextKey = nextSlide ? `${session.sessionId}:${nextSlide.id}:${nextStep}` : `${session.sessionId}:end`;
  if (lastUpNextKey !== nextKey || !upNext.childElementCount) {
    lastUpNextKey = nextKey;
    const label = document.createElement('p');
    label.className = 'up-next-label';
    label.textContent = nextLabel;
    if (nextSlide) {
      const miniStage = document.createElement('div');
      miniStage.id = 'up-next-stage';
      miniStage.className = 'stage up-next-stage';
      miniStage.setAttribute('aria-label', 'Next slide preview');
      upNext.replaceChildren(label, miniStage);
      void renderStage(miniStage, snapshot.stage, nextSlide, nextStep).catch(errorNotice);
    } else {
      upNext.replaceChildren(label);
    }
  }
  const notes = session.notes?.[snapshot.slideId] || slide?.notes || '';
  $('speaker-notes').replaceChildren(markdown(notes));
  const reviewItems = slide?.comments?.filter(c => !c.resolved) ?? [];
  const liveItems = (session.parkingLot ?? []).filter(p => p.slideId === snapshot.slideId);
  const totalPrivateComments = reviewItems.length + liveItems.length;
  text('presenter-comment-count', totalPrivateComments ? `${totalPrivateComments} · Private` : 'Private');
  const presenterCommentList = $('presenter-comments-list');
  presenterCommentList.replaceChildren();
  for (const item of reviewItems) {
    const row = document.createElement('div');
    row.className = 'presenter-comment-row';
    row.textContent = item.author ? `[Review · ${item.author}] ${item.text}` : `[Review] ${item.text}`;
    presenterCommentList.append(row);
  }
  for (const pin of liveItems) {
    const row = document.createElement('div');
    row.className = 'presenter-comment-row';
    const span = document.createElement('span');
    span.textContent = `[Pin] ${pin.text}`;
    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.textContent = '×';
    delBtn.title = 'Remove pin';
    delBtn.addEventListener('click', () => { void sendEvent('delete-comment', { commentId: pin.id }); });
    row.append(span, delBtn);
    presenterCommentList.append(row);
  }
  const jump = $<HTMLSelectElement>('jump');
  jump.replaceChildren();
  slides.forEach((item, position) => jump.add(new Option(`${position + 1}. ${optionLabel(item.title || item.body.match(/^#{1,3}\s+(.+)$/m)?.[1] || item.id)}`, item.id)));
  jump.value = snapshot.slideId;
  const byId = new Map(slides.map(item => [item.id, item]));
  const children = slides.filter(item => item.parent === snapshot.slideId);
  const siblings = slides.filter(item => item.parent === slide?.parent);
  const siblingIndex = siblings.findIndex(item => item.id === snapshot.slideId);
  const canReturnParent = Boolean((slide?.parent && byId.has(slide.parent)) || (session.returnSlideId && byId.has(session.returnSlideId)));
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-nav]')) {
    const direction = button.dataset.nav;
    button.disabled = direction === 'parent' ? !canReturnParent
      : direction === 'down' ? !children.length
      : direction === 'up' ? !canReturnParent
      : direction === 'left' ? siblingIndex <= 0 : siblingIndex >= siblings.length - 1;
  }
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-tool]')) {
    button.setAttribute('aria-pressed', String(button.dataset.tool === tool));
  }
  $('blank').setAttribute('aria-pressed', String(overlayMode(snapshot.overlay?.mode) === 'canvas'));
  $('blackout').setAttribute('aria-pressed', String(overlayMode(snapshot.overlay?.mode) === 'blackout'));
  $('undo').toggleAttribute('disabled', !snapshot.overlay?.strokes?.length);
  $('redo').toggleAttribute('disabled', !snapshot.overlay?.canRedo);
  $('clear').toggleAttribute('disabled', !snapshot.overlay?.strokes?.length);
  $('save-annotations').toggleAttribute('disabled', !session.hasMarks && !snapshot.overlay?.strokes?.length);
  $('persist-ink').toggleAttribute('disabled', !session.hasMarks && !snapshot.overlay?.strokes?.length);
  $('load-ink').hidden = !session.hasSavedMarks;
  text('share-info', sharing
    ? `Audience URL: ${shareUrl} — network reachability unverified. Share only with trusted viewers.`
    : 'Local only. Sharing is off.');
  text('share-label', sharing ? 'Stop LAN sharing' : 'Share on LAN…');
  drawViewers();
}
function drawViewers(): void {
  $('share-viewers').hidden = !sharing;
  const qrHost = $('share-qr');
  if (!sharing || !shareUrl) {
    if (lastRenderedQrUrl) {
      qrHost.replaceChildren();
      lastRenderedQrUrl = '';
    }
  } else if (lastRenderedQrUrl !== shareUrl) {
    try {
      qrHost.innerHTML = renderQrSvg(shareUrl);
      lastRenderedQrUrl = shareUrl;
    } catch {
      qrHost.replaceChildren();
      lastRenderedQrUrl = '';
    }
  }
  text('share-viewer-count', !shareViewers.length ? 'No LAN viewers connected.'
    : `${shareViewers.length} LAN viewer${shareViewers.length === 1 ? '' : 's'}`);
  renderViewers($('share-viewer-list'), shareViewers);
}
async function refreshViewers(): Promise<void> {
  if (!session || !sharing) return;
  try {
    const { share } = await request<{ share: { viewers: Viewer[] } | null }>(
      `/api/sessions/${encodeURIComponent(session.sessionId)}/share`);
    shareViewers = share?.viewers ?? [];
    drawViewers();
  } catch { /* the next poll retries; presenter errors surface through normal actions */ }
}
async function sendEvent(action: string, extra: Record<string, unknown> = {}): Promise<void> {
  if (!session || eventPending) return;
  eventPending = true;
  try {
    const result = await request<{ snapshot: Snapshot; notes: Record<string, string>; hasMarks?: boolean; hasSavedMarks?: boolean }>(
      `/api/sessions/${encodeURIComponent(session.sessionId)}/events`, 'POST',
      { sequence: session.snapshot.sequence, action, ...extra });
    session.snapshot = result.snapshot;
    session.notes = result.notes;
    session.hasMarks = result.hasMarks === true;
    session.hasSavedMarks = result.hasSavedMarks === true;
    drawPresenter();
  } catch (error) {
    errorNotice(error);
    try {
      const current = await request<{ snapshot: Snapshot; notes: Record<string, string>; hasMarks?: boolean; hasSavedMarks?: boolean }>(`/api/sessions/${encodeURIComponent(session.sessionId)}`);
      session.snapshot = current.snapshot;
      session.notes = current.notes;
      session.hasMarks = current.hasMarks === true;
      session.hasSavedMarks = current.hasSavedMarks === true;
      drawPresenter();
    } catch (refreshError) { status(`Presentation disconnected: ${message(refreshError)}`, true); }
  } finally { eventPending = false; }
}

type ClientExportFormat = 'html' | 'pdf' | 'png' | 'jpg' | 'svg' | 'webm' | 'gif';

let exporting = false;
async function downloadArtifact(
  path: string,
  format: ClientExportFormat,
  includeMarks = true,
  extra?: { readonly slideId?: string; readonly pdfLayout?: PdfLayout; readonly passphrase?: string },
): Promise<void> {
  if (exporting) return;
  exporting = true;
  document.querySelectorAll<HTMLDetailsElement>('details.export-menu[open]').forEach(menu => { menu.open = false; });
  notify(`Exporting ${format.toUpperCase()}…`);
  try {
    const send = () => fetch(path, {
      method: 'POST',
      headers: { 'X-Slides-Token': token, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        format,
        includeMarks,
        ...(extra?.slideId ? { slideId: extra.slideId } : {}),
        ...(format === 'pdf' && extra?.pdfLayout && extra.pdfLayout !== 'slides' ? { pdfLayout: extra.pdfLayout } : {}),
        ...(format === 'html' && extra?.passphrase ? { passphrase: extra.passphrase } : {}),
      }),
    });
    let response = await send();
    if (response.status === 403 && response.headers.get('content-type')?.includes('application/json')) {
      const data = await response.clone().json().catch(() => null) as { error?: string } | null;
      if (data?.error === 'Owner token required') {
        token = (await loadBootstrap()).token;
        response = await send();
      }
    }
    if (!response.ok) {
      const data = await response.json().catch(() => null) as { error?: string } | null;
      throw new Error(data?.error || `Export failed (${response.status}).`);
    }
    const disposition = response.headers.get('content-disposition') || '';
    const filename = /filename="([^"]+)"/.exec(disposition)?.[1] || `presentation.${format}`;
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    notify(`Exported ${filename}.`);
  } catch (error) {
    errorNotice(error);
  } finally {
    exporting = false;
  }
}

async function exportFromEditor(format: ClientExportFormat): Promise<void> {
  clearTimeout(saveTimer);
  clearTimeout(compileTimer);
  if (!canEditPreview()) { notify('Wait for a valid, current preview before exporting.'); return; }
  if (isDirty() && !(await save())) return;
  if (!canEditPreview() || !deckId) { notify('Fix diagnostics before exporting.'); return; }
  const rawLayout = $<HTMLSelectElement>('export-pdf-layout').value;
  const pdfLayout = isValidPdfLayout(rawLayout) ? rawLayout : 'slides';
  const passphrase = $<HTMLInputElement>('export-html-passphrase').value;
  await downloadArtifact(`/api/decks/${encodeURIComponent(deckId)}/export`, format, false, { pdfLayout, passphrase });
}

async function exportFromPresenter(format: ClientExportFormat, includeMarks = true): Promise<void> {
  if (!session) return;
  const rawLayout = $<HTMLSelectElement>('presenter-export-pdf-layout').value;
  const pdfLayout = isValidPdfLayout(rawLayout) ? rawLayout : 'slides';
  const passphrase = $<HTMLInputElement>('presenter-export-html-passphrase').value;
  await downloadArtifact(`/api/sessions/${encodeURIComponent(session.sessionId)}/export`, format, includeMarks, { pdfLayout, passphrase });
}
async function startPresentation(): Promise<void> {
  clearTimeout(saveTimer);
  clearTimeout(compileTimer);
  if (!canEditPreview()) { notify('Wait for a valid, current preview before presenting.'); return; }
  if (isDirty() && !(await save())) return;
  if (!canEditPreview()) { notify('Fix diagnostics before presenting.'); return; }
  try {
    presenterStreamAbort?.abort();
    session = await request<SessionResponse>('/api/sessions', 'POST', { deckId, revision });
    sharing = false;
    shareViewers = [];
    timerState = createTimerState(Date.now(), Number($<HTMLSelectElement>('timer-target').value) || 0, timerState.showClock);
    rehearsalState = createRehearsalState(session.snapshot.slideId, Date.now());
    const masterCfg = session.snapshot.stage.master;
    autoAdvanceEnabled = masterCfg?.loop === true || Number(masterCfg?.duration) > 0;
    lastAutoStepKey = `${session.sessionId}:${session.snapshot.slideId}:${session.snapshot.step}`;
    slideEnteredAt = Date.now();
    $('kiosk-auto').setAttribute('aria-pressed', String(autoAdvanceEnabled));
    text('page-title', session.snapshot.stage.title);
    show('presentation');
    drawPresenter();
    const activeSessionId = session.sessionId;
    const streamController = new AbortController();
    presenterStreamAbort = streamController;
    void (async () => {
      while (!streamController.signal.aborted && session?.sessionId === activeSessionId) {
        try {
          const outcome = await consumeEventStream(
            `/api/sessions/${encodeURIComponent(activeSessionId)}/stream`,
            { 'X-Slides-Token': token },
            streamController.signal,
            (eventName, payload) => {
              if (eventName === 'viewers' && payload && typeof payload === 'object' && 'viewers' in payload) {
                shareViewers = (payload as { viewers?: Viewer[] }).viewers ?? [];
                if (page === 'presentation') drawViewers();
              }
            },
          );
          if (outcome === 'ended') break;
        } catch { /* fallback poll in timer handles transient stream drops */ }
        if (!streamController.signal.aborted) await new Promise(resolve => setTimeout(resolve, 1500));
      }
    })();
  } catch (error) { errorNotice(error); }
}
function sendPointer(pointer: { x: number; y: number } | null, force = false): void {
  if (!session || page !== 'presentation') return;
  const now = Date.now();
  if (!force && pointer !== null && now - lastPointerSent < 35) return;
  lastPointerSent = now;
  void request(`/api/sessions/${encodeURIComponent(session.sessionId)}/pointer`, 'POST', { pointer }).catch(() => {});
}
function sendViewport(viewport: MagnifierViewport | null, force = false): void {
  if (!session || page !== 'presentation') return;
  const active = viewport && viewport.zoom > 1.001 ? viewport : null;
  session.snapshot.overlay.viewport = active;
  drawViewport($('stage'), $<SVGSVGElement>('ink'), $('stage-frame'), active);
  const now = Date.now();
  if (!force && active !== null && now - lastViewportSent < 35) return;
  lastViewportSent = now;
  void request(`/api/sessions/${encodeURIComponent(session.sessionId)}/viewport`, 'POST', { viewport: active }).catch(() => {});
}
function point(event: PointerEvent | WheelEvent): { x: number; y: number } {
  const box = $('stage-frame').getBoundingClientRect();
  return {
    x: Math.max(0, Math.min(1, (event.clientX - box.left) / box.width)),
    y: Math.max(0, Math.min(1, (event.clientY - box.top) / box.height)),
  };
}
function toggleTool(value: typeof tool): void {
  const wasLaser = tool === 'laser';
  const wasZoom = tool === 'zoom';
  tool = tool === value ? null : value;
  $('stage-frame').dataset.tool = tool || '';
  $('laser').hidden = true;
  if (wasLaser && tool !== 'laser') sendPointer(null, true);
  if (tool === 'zoom') {
    if (magnifierViewport.zoom <= 1.01) magnifierViewport = { zoom: 2, panX: 0.5, panY: 0.5 };
    sendViewport(magnifierViewport, true);
  } else if (wasZoom) {
    magnifierViewport = DEFAULT_MAGNIFIER_VIEWPORT;
    sendViewport(null, true);
  }
  drawPresenter();
}
function presenterKeys(event: KeyboardEvent): void {
  if (page !== 'presentation' || dialog('shortcuts-dialog').open || dialog('share-dialog').open ||
    dialog('end-dialog').open || drawing) return;
  if (event.key === 'Escape' && tool) {
    toggleTool(null);
    return;
  }
  if (event.target instanceof HTMLElement && (event.target.closest('input, textarea, select, button, [contenteditable]'))) return;
  const shortcut = event.key;
  if ((event.ctrlKey || event.metaKey) && (shortcut.toLowerCase() === 'y' || (event.shiftKey && shortcut.toLowerCase() === 'z'))) {
    event.preventDefault();
    void sendEvent('redo');
    return;
  }
  if ((event.ctrlKey || event.metaKey) && shortcut.toLowerCase() === 'z') {
    event.preventDefault();
    void sendEvent('undo');
    return;
  }
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  const navigation: Record<string, string> = {
    ' ': 'next', PageDown: 'next', PageUp: 'previous', Backspace: 'previous',
    ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
  };
  if (navigation[shortcut]) {
    event.preventDefault();
    void sendEvent(navigation[shortcut]);
  } else if (shortcut.toLowerCase() === 'b') void sendEvent('mode', { mode: overlayMode(session?.snapshot.overlay?.mode) === 'blackout' ? 'normal' : 'blackout' });
  else if (shortcut.toLowerCase() === 'c') void sendEvent('mode', { mode: overlayMode(session?.snapshot.overlay?.mode) === 'canvas' ? 'normal' : 'canvas' });
  else if (shortcut.toLowerCase() === 'd') toggleTool('pen');
  else if (shortcut.toLowerCase() === 'h') toggleTool('highlighter');
  else if (shortcut.toLowerCase() === 'e') toggleTool('eraser');
  else if (shortcut.toLowerCase() === 'l') toggleTool('laser');
  else if (shortcut.toLowerCase() === 'z') toggleTool('zoom');
  else if (tool === 'zoom' && (shortcut === '+' || shortcut === '=')) {
    magnifierViewport = stepMagnifierZoom(magnifierViewport, 0.25);
    sendViewport(magnifierViewport, true);
  } else if (tool === 'zoom' && shortcut === '-') {
    magnifierViewport = stepMagnifierZoom(magnifierViewport, -0.25);
    sendViewport(magnifierViewport, true);
  } else if (tool === 'zoom' && shortcut === '0') {
    magnifierViewport = DEFAULT_MAGNIFIER_VIEWPORT;
    sendViewport(null, true);
  }
  else if (shortcut === 'Escape') toggleTool(null);
}

function populateTemplates(options: readonly DeckTemplateOption[] = builtInTemplates): void {
  const select = $<HTMLSelectElement>('deck-template');
  const current = select.value || 'blank';
  select.replaceChildren(...options.map(item => new Option(item.label, item.id)));
  if ([...select.options].some(opt => opt.value === current)) select.value = current;
}

function populatePdfLayouts(): void {
  for (const id of ['export-pdf-layout', 'presenter-export-pdf-layout']) {
    const select = $<HTMLSelectElement>(id);
    const current = select.value;
    select.replaceChildren(...pdfLayoutOptions.map(item => new Option(item.label, item.id)));
    if (pdfLayouts.includes(current as PdfLayout)) select.value = current;
  }
}

function wire(): void {
  $<HTMLSelectElement>('theme').replaceChildren(...themeNames.map(name => new Option(optionLabel(name), name)));
  populateTemplates();
  populatePdfLayouts();
  $('create').addEventListener('click', () => {
    const name = $<HTMLInputElement>('deck-name').value.trim();
    if (!name) { notify('Enter a deck name.'); return; }
    if (/\.[A-Za-z0-9]+$/.test(name) && !/\.(?:md|mdx)$/i.test(name)) {
      notify('Deck filenames must end in .md or .mdx.');
      return;
    }
    const template = $<HTMLSelectElement>('deck-template').value || 'blank';
    void libraryAction({ action: 'create', name, template });
  });
  $('open-demo').addEventListener('click', () => void libraryAction({ action: 'demo' }));
  $('open-leakmon-demo').addEventListener('click', () => void libraryAction({ action: 'demo', demo: 'leakmon' }));
  $('open').addEventListener('click', () => {
    const input = $<HTMLInputElement>('deck-path');
    const path = input.value.trim();
    if (!path) { notify('Enter an absolute path.'); return; }
    const id = input.dataset.relinkId;
    void libraryAction(id ? { action: 'relink', id, path } : { action: 'open', path });
    delete input.dataset.relinkId;
    text('open', 'Open file');
  });
  $('deck-path').addEventListener('keydown', event => { if (event.key === 'Enter') $('open').click(); });
  $('deck-name').addEventListener('keydown', event => { if (event.key === 'Enter') $('create').click(); });
  $<HTMLInputElement>('library-search').addEventListener('input', event => {
    libraryQuery = (event.currentTarget as HTMLInputElement).value;
    renderLibrary();
  });
  $<HTMLSelectElement>('library-sort').addEventListener('change', event => {
    librarySort = (event.currentTarget as HTMLSelectElement).value as LibrarySort;
    renderLibrary();
  });
  $('skip-to-main').addEventListener('click', event => {
    event.preventDefault();
    const target = page === 'presentation' ? $('stage-frame')
      : page === 'editor' ? ($('master-pane').hidden ? (view === 'preview' ? $('preview') : sourceInput) : $('settings-fields'))
      : $<HTMLInputElement>('deck-name');
    if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) && !target.hasAttribute('tabindex')) {
      target.tabIndex = -1;
    }
    target.focus();
  });
  $('home').addEventListener('click', event => {
    event.preventDefault();
    if (page === 'presentation') { dialog('end-dialog').showModal(); return; }
    if (isDirty() && !confirm('Leave without saving your draft?')) return;
    clearTimeout(saveTimer);
    deckId = '';
    lastRenamableSource = '';
    show('library');
    void request<{ library: LibraryEntry[]; templates?: DeckTemplateOption[] }>('/api/library')
      .then(res => { library = res.library; if (res.templates) populateTemplates(res.templates); renderLibrary(); })
      .catch(() => {});
    updateSaveButton();
    text('page-title', '');
    $('save-status').hidden = true;
  });
  $('edit-title').addEventListener('click', () => {
    const input = $<HTMLInputElement>('title-input');
    input.value = compiled?.title || '';
    $('edit-title').hidden = true;
    $('page-title').hidden = true;
    input.hidden = false;
    input.focus();
    input.select();
  });
  $<HTMLInputElement>('title-input').addEventListener('keydown', event => {
    if (event.key === 'Escape') { $('title-input').hidden = true; $('page-title').hidden = false; $('edit-title').hidden = false; }
    if (event.key === 'Enter') {
      try {
        editSource(setDeckTitle(sourceInput.value, $<HTMLInputElement>('title-input').value));
        $('title-input').hidden = true;
        $('page-title').hidden = false;
        $('edit-title').hidden = false;
      } catch (error) { errorNotice(error); }
    }
  });
  for (const button of document.querySelectorAll<HTMLButtonElement>('button[data-view]')) {
    button.addEventListener('click', () => setView(button.dataset.view as View));
  }
  $('hide-preview').addEventListener('click', () => setView('source'));
  $('show-preview').addEventListener('click', () => setView('split'));
  $('toggle-find').addEventListener('click', () => setFindBarOpen(!findBarOpen));
  $('toggle-spellcheck').addEventListener('click', () => setSpellcheck(!spellcheckEnabled));
  let latestBaselineDeck: Deck | null = null;
  let latestBaselineStatus = '';
  const renderDiffDialogList = (): void => {
    const listEl = $('diff-list');
    const summaryEl = $('diff-summary');
    listEl.replaceChildren();
    if (latestBaselineStatus) {
      summaryEl.textContent = '';
      listEl.textContent = latestBaselineStatus;
      return;
    }
    if (!compiled) {
      summaryEl.textContent = '';
      listEl.textContent = 'Fix syntax errors in the current draft to view visual slide diff.';
      return;
    }
    const diff = computeDeckVisualDiff(latestBaselineDeck, compiled);
    const parts = [
      `+${diff.summary.added} added`,
      `-${diff.summary.removed} removed`,
      `~${diff.summary.modified} modified`,
      `${diff.summary.unchanged} unchanged`,
    ];
    if (diff.summary.masterChanged) parts.push('master changed');
    summaryEl.textContent = parts.join(' · ');

    const changesOnly = $<HTMLInputElement>('diff-changes-only').checked;
    const visible = changesOnly ? diff.entries.filter(entry => entry.status !== 'unchanged') : diff.entries;
    if (!visible.length) {
      listEl.textContent = diff.summary.masterChanged
        ? 'Master / theme settings changed; uncheck "Changed slides only" to inspect all slides.'
        : 'No slide differences against selected baseline.';
      return;
    }
    const buildMiniStage = (deckObj: Deck | null, slideObj: Slide | undefined, emptyLabel: string): HTMLElement => {
      const box = document.createElement('div');
      box.className = 'diff-stage-cell';
      if (!deckObj || !slideObj) {
        const empty = document.createElement('div');
        empty.className = 'diff-stage-empty';
        empty.textContent = emptyLabel;
        box.append(empty);
        return box;
      }
      const stageEl = document.createElement('div');
      stageEl.className = 'stage deck-cover-stage';
      stageEl.setAttribute('aria-hidden', 'true');
      box.append(stageEl);
      const stageModel: Stage = {
        title: deckObj.title,
        theme: deckObj.theme,
        master: deckObj.master,
        slides: [slideObj],
        total: Math.max(1, deckObj.slides.length),
        ...(deckObj.assetBase ? { assetBase: deckObj.assetBase } : {}),
      };
      void renderStage(stageEl, stageModel, slideObj, slideObj.reveals.length).catch(() => {});
      return box;
    };
    for (const entry of visible) {
      const card = document.createElement('article');
      card.className = `diff-card diff-${entry.status}`;
      const head = document.createElement('header');
      head.className = 'diff-card-head';
      const titleSpan = document.createElement('strong');
      titleSpan.textContent = `${entry.title} (${entry.id})`;
      const badge = document.createElement('span');
      badge.className = `diff-badge diff-badge-${entry.status}`;
      badge.textContent = entry.status === 'modified'
        ? `modified: ${entry.changedFields.join(', ')}`
        : entry.status;
      head.append(titleSpan, badge);
      const pair = document.createElement('div');
      pair.className = 'diff-stage-pair';
      pair.append(
        buildMiniStage(latestBaselineDeck, entry.baselineSlide, 'Not in baseline'),
        buildMiniStage(compiled, entry.draftSlide, 'Removed in draft'),
      );
      card.append(head, pair);
      listEl.append(card);
    }
  };
  const refreshVisualDiff = async (): Promise<void> => {
    if (!deckId) return;
    const target = $<HTMLSelectElement>('diff-target').value === 'head' ? 'head' : 'disk';
    latestBaselineStatus = 'Loading baseline…';
    latestBaselineDeck = null;
    renderDiffDialogList();
    try {
      const [baseRes, draftRes] = await Promise.all([
        request<{ available: boolean; reason?: string; deck: Deck | null }>(
          `/api/decks/${encodeURIComponent(deckId)}/baseline?target=${target}`,
        ),
        request<{ deck: Deck | null; diagnostics: Diagnostic[] }>('/api/compile', 'POST', { text: sourceInput.value, deckId }),
      ]);
      if (draftRes.deck) compiled = draftRes.deck;
      if (!baseRes.available) {
        latestBaselineStatus = baseRes.reason || 'Baseline unavailable.';
      } else if (!baseRes.deck) {
        latestBaselineStatus = 'Baseline source contains syntax errors and cannot be rendered.';
      } else {
        latestBaselineStatus = '';
        latestBaselineDeck = baseRes.deck;
      }
    } catch (error) {
      latestBaselineStatus = `Failed to load baseline: ${message(error)}`;
    }
    renderDiffDialogList();
  };
  $('open-slide-diff').addEventListener('click', () => {
    if (!deckId) return;
    dialog('diff-dialog').showModal();
    void refreshVisualDiff();
  });
  $<HTMLSelectElement>('diff-target').addEventListener('change', () => {
    void refreshVisualDiff();
  });
  $<HTMLInputElement>('diff-changes-only').addEventListener('change', () => {
    renderDiffDialogList();
  });
  const syncImportConfirmState = (): void => {
    const checked = document.querySelectorAll<HTMLInputElement>('#import-slides-list input[type="checkbox"]:checked');
    $<HTMLButtonElement>('confirm-import-slides').disabled = checked.length === 0;
  };
  const loadImportSourceSlides = async (sourceDeckId: string): Promise<void> => {
    const listEl = $('import-slides-list');
    listEl.replaceChildren();
    $<HTMLButtonElement>('confirm-import-slides').disabled = true;
    if (!sourceDeckId || !deckId) return;
    listEl.textContent = 'Loading slides…';
    try {
      const res = await request<{
        slides: Array<{ id: string; title: string; layout: string; section?: string; hidden?: boolean; referencedAssets: string[] }>;
      }>(`/api/decks/${encodeURIComponent(deckId)}/import-slides?sourceDeckId=${encodeURIComponent(sourceDeckId)}`);
      listEl.replaceChildren();
      if (!res.slides.length) {
        listEl.textContent = 'No importable ::slide directives found in this deck.';
        return;
      }
      res.slides.forEach((slide, idx) => {
        const row = document.createElement('label');
        row.className = 'import-slide-row';
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.value = slide.id;
        cb.addEventListener('change', syncImportConfirmState);
        const info = document.createElement('span');
        info.className = 'import-slide-title';
        info.textContent = `${idx + 1}. ${slide.title}`;
        const meta = document.createElement('span');
        meta.className = 'import-slide-meta';
        const tags = [slide.layout];
        if (slide.section) tags.push(slide.section);
        if (slide.referencedAssets.length) tags.push(`${slide.referencedAssets.length} asset(s)`);
        meta.textContent = tags.join(' · ');
        row.append(cb, info, meta);
        listEl.append(row);
      });
    } catch (error) {
      listEl.textContent = `Could not load slides: ${message(error)}`;
    }
  };
  $('open-import-slides').addEventListener('click', async () => {
    if (!deckId) return;
    try {
      const latest = await request<{ library: LibraryEntry[] }>('/api/library');
      library = latest.library;
    } catch { /* keep cached library */ }
    const candidates = library.filter(entry => !entry.missing && entry.id !== deckId);
    const select = $<HTMLSelectElement>('import-source-deck');
    select.replaceChildren();
    const listEl = $('import-slides-list');
    listEl.replaceChildren();
    $<HTMLButtonElement>('confirm-import-slides').disabled = true;
    if (!candidates.length) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = 'No other decks in library';
      select.append(opt);
      listEl.textContent = 'Create or open another .mdx deck in your library first.';
      dialog('import-slides-dialog').showModal();
      return;
    }
    for (const entry of candidates) {
      const opt = document.createElement('option');
      opt.value = entry.id;
      opt.textContent = `${entry.deckTitle || entry.title || entry.name} (${entry.name})`;
      select.append(opt);
    }
    dialog('import-slides-dialog').showModal();
    await loadImportSourceSlides(select.value);
  });
  $<HTMLSelectElement>('import-source-deck').addEventListener('change', event => {
    void loadImportSourceSlides((event.currentTarget as HTMLSelectElement).value);
  });
  $('import-select-all').addEventListener('click', () => {
    for (const cb of document.querySelectorAll<HTMLInputElement>('#import-slides-list input[type="checkbox"]')) cb.checked = true;
    syncImportConfirmState();
  });
  $('import-select-none').addEventListener('click', () => {
    for (const cb of document.querySelectorAll<HTMLInputElement>('#import-slides-list input[type="checkbox"]')) cb.checked = false;
    syncImportConfirmState();
  });
  $('confirm-import-slides').addEventListener('click', async () => {
    const sourceDeckId = $<HTMLSelectElement>('import-source-deck').value;
    const slideIds = [...document.querySelectorAll<HTMLInputElement>('#import-slides-list input[type="checkbox"]:checked')].map(cb => cb.value);
    if (!deckId || !sourceDeckId || !slideIds.length) return;
    const btn = $<HTMLButtonElement>('confirm-import-slides');
    btn.disabled = true;
    try {
      const res = await request<{ text: string; importedIds: string[]; start: number; copiedAssets: string[] }>(
        `/api/decks/${encodeURIComponent(deckId)}/import-slides`,
        'POST',
        { sourceDeckId, slideIds, targetText: sourceInput.value, ...(selected ? { afterSlideId: selected } : {}) },
      );
      if (!$('master-pane').hidden) setView(view);
      editSource(res.text);
      if (res.importedIds[0]) selected = res.importedIds[0];
      dialog('import-slides-dialog').close();
      scrollSourceToOffset(res.start);
      const assetNote = res.copiedAssets.length ? ` (${res.copiedAssets.length} asset(s) copied)` : '';
      notify(`Imported ${res.importedIds.length} ${res.importedIds.length === 1 ? 'slide' : 'slides'}${assetNote}.`);
    } catch (error) {
      errorNotice(error);
      syncImportConfirmState();
    }
  });
  try {
    if (localStorage.getItem('slides-spellcheck') === '1') setSpellcheck(true);
  } catch { /* ignore */ }
  $('find-close').addEventListener('click', () => setFindBarOpen(false));
  $<HTMLInputElement>('find-query').addEventListener('input', () => {
    activeMatchIndex = 0;
    revealFindMatch(0, true);
  });
  $<HTMLInputElement>('find-case').addEventListener('change', () => {
    activeMatchIndex = 0;
    revealFindMatch(0, true);
  });
  $<HTMLInputElement>('find-query').addEventListener('keydown', event => {
    if (event.key === 'Enter') {
      event.preventDefault();
      revealFindMatch(event.shiftKey ? -1 : 1, true);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      setFindBarOpen(false);
    }
  });
  $<HTMLInputElement>('replace-text').addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      event.preventDefault();
      setFindBarOpen(false);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      $('replace-one').click();
    }
  });
  $('find-next').addEventListener('click', () => revealFindMatch(1, false));
  $('find-prev').addEventListener('click', () => revealFindMatch(-1, false));
  $('replace-one').addEventListener('click', () => {
    const matches = currentFindMatches();
    if (!matches.length) { refreshFindCount(matches); return; }
    if (activeMatchIndex < 0 || activeMatchIndex >= matches.length) activeMatchIndex = 0;
    const replacement = $<HTMLInputElement>('replace-text').value;
    const { text: updated } = replaceMatchAt(sourceInput.value, matches[activeMatchIndex], replacement);
    editSource(updated);
    revealFindMatch(0, false);
  });
  $('replace-all').addEventListener('click', () => {
    const query = $<HTMLInputElement>('find-query').value;
    if (!query) return;
    const caseSensitive = $<HTMLInputElement>('find-case').checked;
    const replacement = $<HTMLInputElement>('replace-text').value;
    const { text: updated, count } = replaceAllMatches(sourceInput.value, query, replacement, { caseSensitive });
    if (count > 0) {
      editSource(updated);
      refreshFindCount();
      notify(`Replaced ${count} ${count === 1 ? 'occurrence' : 'occurrences'}.`);
    }
  });
  sourceInput.addEventListener('input', () => {
    if (findBarOpen) refreshFindCount();
  });
  $('toggle-sorter-grid').addEventListener('click', () => {
    sorterGrid = !sorterGrid;
    updateEditor();
  });
  $('toggle-outline').addEventListener('click', () => setOutlineHidden(!outlineHidden));
  const splitter = $('pane-splitter');
  try {
    const savedSplit = Number(localStorage.getItem('slides-split-percent'));
    if (Number.isFinite(savedSplit) && savedSplit >= 20 && savedSplit <= 80) applySplitPercent(savedSplit, false);
  } catch { /* ignore */ }
  let draggingSplit: number | null = null;
  splitter.addEventListener('pointerdown', event => {
    if (event.button !== 0 || view !== 'split') return;
    event.preventDefault();
    draggingSplit = event.pointerId;
    splitter.dataset.dragging = 'true';
    splitter.setPointerCapture(event.pointerId);
  });
  splitter.addEventListener('pointermove', event => {
    if (draggingSplit !== event.pointerId) return;
    const rect = $('editor-panes').getBoundingClientRect();
    const stacked = window.innerWidth <= 960;
    const ratio = stacked
      ? ((event.clientY - rect.top) / Math.max(1, rect.height)) * 100
      : ((event.clientX - rect.left) / Math.max(1, rect.width)) * 100;
    applySplitPercent(ratio);
  });
  const endSplitDrag = (event: PointerEvent) => {
    if (draggingSplit !== event.pointerId) return;
    draggingSplit = null;
    delete splitter.dataset.dragging;
  };
  splitter.addEventListener('pointerup', endSplitDrag);
  splitter.addEventListener('pointercancel', endSplitDrag);
  splitter.addEventListener('dblclick', () => applySplitPercent(50));
  splitter.addEventListener('keydown', event => {
    if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') { event.preventDefault(); applySplitPercent(splitPercent - 5); }
    else if (event.key === 'ArrowRight' || event.key === 'ArrowDown') { event.preventDefault(); applySplitPercent(splitPercent + 5); }
    else if (event.key === 'Home') { event.preventDefault(); applySplitPercent(25); }
    else if (event.key === 'End') { event.preventDefault(); applySplitPercent(75); }
  });
  $<HTMLSelectElement>('theme').addEventListener('change', event => {
    try { editSource(setTheme(sourceInput.value, (event.target as HTMLSelectElement).value)); }
    catch (error) { errorNotice(error); }
  });
  sourceInput.addEventListener('input', () => {
    try {
      const change = propagateSlideIdChange(lastRenamableSource, sourceInput.value);
      if (change) {
        if (change.text !== sourceInput.value) {
          const start = sourceInput.selectionStart;
          const end = sourceInput.selectionEnd;
          const shifted = (position: number) => position + change.replacements
            .filter(replacement => replacement.end <= position).length * (change.newId.length - change.oldId.length);
          sourceInput.value = change.text;
          if (document.activeElement === sourceInput) sourceInput.setSelectionRange(shifted(start), shifted(end));
        }
        if (selected === change.oldId) selected = change.newId;
      }
    } catch (error) { errorNotice(error); }
    if (hasUniqueSlideIds(sourceInput.value)) lastRenamableSource = sourceInput.value;
    if (!applyingHistory) {
      clearTimeout(historyDebounce);
      historyDebounce = setTimeout(() => {
        editorHistory = pushHistory(editorHistory, sourceInput.value);
        updateHistoryButtons();
      }, 350);
    }
    updateSaveButton();
    scheduleCompile();
    scheduleSave();
  });
  sourceInput.addEventListener('keydown', event => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
      event.preventDefault();
      clearTimeout(saveTimer);
      void save();
    }
    if (event.key === 'Tab') {
      event.preventDefault();
      const start = sourceInput.selectionStart;
      sourceInput.setRangeText('  ', start, sourceInput.selectionEnd, 'end');
      sourceInput.dispatchEvent(new Event('input'));
    }
  });
  $('save').addEventListener('click', () => { clearTimeout(saveTimer); void save(); });
  $('present').addEventListener('click', () => { void startPresentation(); });
  for (const fmt of ['pdf', 'html', 'png', 'jpg', 'svg', 'webm', 'gif'] as const) {
    $(`export-${fmt}`).addEventListener('click', () => { void exportFromEditor(fmt); });
    $(`presenter-export-${fmt}`).addEventListener('click', () => { void exportFromPresenter(fmt, true); });
  }
  $('save-annotations').addEventListener('click', () => { void exportFromPresenter('pdf', true); });
  $('persist-ink').addEventListener('click', async () => {
    if (!session) return;
    try {
      session = await request<SessionResponse>(`/api/sessions/${encodeURIComponent(session.sessionId)}/annotations`, 'POST', { action: 'save' });
      drawPresenter();
      notify('Saved ink annotations to disk sidecar.');
    } catch (error) { errorNotice(error); }
  });
  $('load-ink').addEventListener('click', async () => {
    if (!session) return;
    try {
      session = await request<SessionResponse>(`/api/sessions/${encodeURIComponent(session.sessionId)}/annotations`, 'POST', { action: 'load' });
      drawPresenter();
      notify('Loaded saved ink annotations.');
    } catch (error) { errorNotice(error); }
  });
  $('rehearse-toggle').addEventListener('click', () => {
    if (!session) return;
    const now = Date.now();
    rehearsalState = rehearsalState.active
      ? pauseRehearsal(rehearsalState, now)
      : startRehearsal(rehearsalState, session.snapshot.slideId, now);
    drawTimer(now);
  });
  $('rehearse-reset').addEventListener('click', () => {
    const now = Date.now();
    rehearsalState = resetRehearsal(session?.snapshot.slideId ?? null, now, rehearsalState.active);
    drawTimer(now);
  });
  $('rehearse-apply').addEventListener('click', async () => {
    if (!session) return;
    const titles: Record<string, string> = {};
    for (const sl of session.snapshot.stage.slides) titles[sl.id] = sl.title || sl.id;
    const summary = snapshotRehearsalSplits(rehearsalState, titles, Date.now());
    const { text: updated, updatedSlideIds } = applyRehearsedDurationsToSource(sourceInput.value, summary);
    if (!updatedSlideIds.length) {
      notify('Record at least 1 second on a slide before saving timings.');
      return;
    }
    editSource(updated);
    if (await save()) {
      notify(`Saved rehearsed durations for ${updatedSlideIds.length} ${updatedSlideIds.length === 1 ? 'slide' : 'slides'}.`);
    }
  });
  $<HTMLDetailsElement>('presenter-rehearsal').addEventListener('toggle', () => drawTimer());
  $('record-webm-toggle').addEventListener('click', async () => {
    if (activeRecorder && activeRecorder.state !== 'inactive') {
      activeRecorder.stop();
      return;
    }
    if (!session) return;
    if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices?.getDisplayMedia) {
      notify('Local .webm screen recording is not supported in this browser.');
      return;
    }
    try {
      const displayStream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      const tracks = [...displayStream.getTracks()];
      if ($<HTMLInputElement>('record-mic').checked && navigator.mediaDevices.getUserMedia) {
        try {
          const micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
          tracks.push(...micStream.getAudioTracks());
        } catch {
          // Proceed with video-only recording when microphone access is declined.
        }
      }
      const combined = new MediaStream(tracks);
      const mimeType = pickSupportedRecordingMime(candidate => MediaRecorder.isTypeSupported(candidate));
      const chunks: BlobPart[] = [];
      const recorder = new MediaRecorder(combined, { mimeType });
      const titleSnapshot = session.snapshot.stage.title;
      recorder.addEventListener('dataavailable', ev => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      });
      recorder.addEventListener('stop', () => {
        for (const trk of tracks) trk.stop();
        if (activeRecorder === recorder) activeRecorder = null;
        if (chunks.length > 0) {
          const blob = new Blob(chunks, { type: 'video/webm' });
          const url = URL.createObjectURL(blob);
          const link = document.createElement('a');
          link.href = url;
          link.download = recordingFilename(titleSnapshot);
          document.body.append(link);
          link.click();
          link.remove();
          setTimeout(() => URL.revokeObjectURL(url), 1500);
          notify(`Saved local recording ${link.download}.`);
        }
        drawTimer();
      });
      displayStream.getVideoTracks()[0]?.addEventListener('ended', () => {
        if (recorder.state !== 'inactive') recorder.stop();
      });
      activeRecorder = recorder;
      recorder.start(500);
      if (!rehearsalState.active) {
        rehearsalState = startRehearsal(rehearsalState, session.snapshot.slideId, Date.now());
      }
      drawTimer();
      notify('Recording local .webm video…');
    } catch (error) {
      if (error instanceof DOMException && error.name === 'NotAllowedError') {
        notify('Screen recording cancelled.');
      } else {
        errorNotice(error);
      }
    }
  });
  $('end-export-pdf').addEventListener('click', () => { void exportFromPresenter('pdf', true); });
  $('end-export-html').addEventListener('click', () => { void exportFromPresenter('html', true); });
  $('use-disk').addEventListener('click', () => {
    if (!diskConflict) return;
    revision = diskConflict.diskRevision;
    sourceNewline = diskConflict.diskText.includes('\r\n') ? '\r\n' : '\n';
    sourceInput.value = diskConflict.diskText;
    savedText = sourceInput.value;
    lastRenamableSource = savedText;
    updateSaveButton();
    conflicted = false;
    diskConflict = null;
    dialog('conflict-dialog').close();
    scheduleCompile();
  });
  $('keep-draft').addEventListener('click', () => {
    if (!diskConflict) return;
    revision = diskConflict.diskRevision;
    sourceNewline = diskConflict.diskText.includes('\r\n') ? '\r\n' : '\n';
    savedText = diskConflict.diskText.replace(/\r\n/g, '\n');
    conflicted = false;
    diskConflict = null;
    dialog('conflict-dialog').close();
    void save();
  });
  $('reset-master').addEventListener('click', () => {
    if (!confirm('Remove presentation master overrides from the source?')) return;
    try {
      let source = sourceInput.value;
      for (const field of masterFields) if (field.name !== 'theme') source = setMaster(source, field.name);
      source = setMaster(source, 'background');
      source = setMaster(source, 'backgroundImage');
      source = setMaster(source, 'backgroundScrim');
      source = setMaster(source, 'backdrop');
      source = setMaster(source, 'footerNumber');
      source = clearTheme(source);
      editSource(source);
      openSettings();
    } catch (error) { errorNotice(error); }
  });
  $('outline').addEventListener('dblclick', () => openSettings());
  $('next').addEventListener('click', () => { void sendEvent('next'); });
  $('previous').addEventListener('click', () => { void sendEvent('previous'); });
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-nav]')) {
    button.addEventListener('click', () => { void sendEvent(button.dataset.nav!); });
  }
  $<HTMLSelectElement>('jump').addEventListener('change', event => {
    void sendEvent('jump', { slideId: (event.target as HTMLSelectElement).value });
  });
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-tool]')) {
    button.addEventListener('click', () => toggleTool(button.dataset.tool as typeof tool));
  }
  $('editor-undo').addEventListener('click', () => applyEditorHistory('undo'));
  $('editor-redo').addEventListener('click', () => applyEditorHistory('redo'));
  $('undo').addEventListener('click', () => { void sendEvent('undo'); });
  $('redo').addEventListener('click', () => { void sendEvent('redo'); });
  $('clear').addEventListener('click', () => { void sendEvent('clear'); });
  for (const [id, mode] of [['blank', 'canvas'], ['blackout', 'blackout']]) {
    $(id).addEventListener('click', () => {
      void sendEvent('mode', { mode: overlayMode(session?.snapshot.overlay?.mode) === mode ? 'normal' : mode });
    });
  }
  $('shortcuts').addEventListener('click', () => dialog('shortcuts-dialog').showModal());
  const submitParkingNote = () => {
    const input = $<HTMLInputElement>('parking-lot-input');
    const val = input.value.trim();
    if (!val || !session) return;
    input.value = '';
    void sendEvent('comment', { text: val });
  };
  $('add-parking-lot').addEventListener('click', submitParkingNote);
  $<HTMLInputElement>('parking-lot-input').addEventListener('keydown', ev => {
    if (ev.key === 'Enter') { ev.preventDefault(); submitParkingNote(); }
  });
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-close]')) {
    button.addEventListener('click', () => dialog(button.dataset.close!).close());
  }
  const frame = $('stage-frame');
  frame.addEventListener('wheel', event => {
    if (page !== 'presentation' || tool !== 'zoom') return;
    event.preventDefault();
    const delta = event.deltaY < 0 ? 0.25 : -0.25;
    magnifierViewport = stepMagnifierZoom(magnifierViewport, delta, point(event));
    sendViewport(magnifierViewport);
  }, { passive: false });
  frame.addEventListener('pointerdown', event => {
    if (page !== 'presentation' || event.button !== 0 || !tool || eventPending) return;
    if (tool === 'laser') return;
    event.preventDefault();
    if (tool === 'zoom') {
      panningZoom = { pointerId: event.pointerId, lastX: event.clientX, lastY: event.clientY, moved: 0 };
      frame.dataset.panning = 'true';
      frame.setPointerCapture(event.pointerId);
      return;
    }
    if (tool === 'eraser') {
      erasingPointerId = event.pointerId;
      frame.setPointerCapture(event.pointerId);
      lastEraseSent = Date.now();
      void sendEvent('erase', { point: point(event) });
      return;
    }
    drawing = { points: [point(event)], pointer: event.pointerId };
    frame.setPointerCapture(event.pointerId);
  });
  frame.addEventListener('pointermove', event => {
    if (page !== 'presentation') return;
    if (tool === 'zoom' && panningZoom?.pointerId === event.pointerId) {
      const box = frame.getBoundingClientRect();
      const dx = event.clientX - panningZoom.lastX;
      const dy = event.clientY - panningZoom.lastY;
      panningZoom.lastX = event.clientX;
      panningZoom.lastY = event.clientY;
      panningZoom.moved += Math.hypot(dx, dy);
      if (magnifierViewport.zoom > 1.01 && box.width > 0 && box.height > 0) {
        const denomX = box.width * Math.max(0.5, magnifierViewport.zoom - 1);
        const denomY = box.height * Math.max(0.5, magnifierViewport.zoom - 1);
        magnifierViewport = panMagnifier(magnifierViewport, -dx / denomX, -dy / denomY);
        sendViewport(magnifierViewport);
      }
      return;
    }
    if (tool === 'laser') {
      const laser = $('laser');
      laser.hidden = false;
      const position = point(event);
      laser.style.left = `${position.x * 100}%`;
      laser.style.top = `${position.y * 100}%`;
      sendPointer(position);
    }
    if (tool === 'eraser' && erasingPointerId === event.pointerId && !eventPending && Date.now() - lastEraseSent >= 60) {
      lastEraseSent = Date.now();
      void sendEvent('erase', { point: point(event) });
    }
    if (drawing?.pointer === event.pointerId && drawing.points.length < 2000) drawing.points.push(point(event));
  });
  frame.addEventListener('pointerleave', () => {
    $('laser').hidden = true;
    if (tool === 'laser') sendPointer(null, true);
  });
  frame.addEventListener('pointerup', event => {
    if (panningZoom?.pointerId === event.pointerId) {
      const moved = panningZoom.moved;
      panningZoom = null;
      delete frame.dataset.panning;
      if (moved < 5) {
        const delta = magnifierViewport.zoom >= 3 ? -magnifierViewport.zoom : 0.75;
        magnifierViewport = stepMagnifierZoom(magnifierViewport, delta, point(event));
      }
      sendViewport(magnifierViewport, true);
      return;
    }
    if (erasingPointerId === event.pointerId) erasingPointerId = null;
    if (!drawing || drawing.pointer !== event.pointerId) return;
    const points = drawing.points;
    drawing = null;
    if (points.length < 2 || !session) return;
    const stroke: Stroke = {
      slideId: session.snapshot.slideId, step: session.snapshot.step,
      points, tool: tool || 'pen', color: $<HTMLInputElement>('ink-color').value,
      width: Number($<HTMLInputElement>('ink-width').value),
    };
    void sendEvent('stroke', { stroke });
  });
  frame.addEventListener('pointercancel', () => { drawing = null; erasingPointerId = null; panningZoom = null; delete frame.dataset.panning; });
  $('local-audience').addEventListener('click', () => {
    if (!session) return;
    window.open(`/audience/?session=${encodeURIComponent(session.sessionId)}#${encodeURIComponent(session.localKey)}`, '_blank', 'noopener');
  });
  $('copy-share-url').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      text('copy-share-label', 'Copied');
      setTimeout(() => text('copy-share-label', 'Copy audience URL'), 2000);
    } catch (error) { errorNotice(error); }
  });
  $('share').addEventListener('click', async () => {
    if (!session) return;
    if (!sharing) { dialog('share-dialog').showModal(); return; }
    try {
      await request(`/api/sessions/${encodeURIComponent(session.sessionId)}/share`, 'DELETE');
      sharing = false;
      shareUrl = '';
      drawPresenter();
      notify('LAN sharing stopped.');
    } catch (error) { errorNotice(error); }
  });
  $('start-share').addEventListener('click', async () => {
    if (!session) return;
    const host = $<HTMLSelectElement>('share-host').value;
    const portStart = Number($<HTMLInputElement>('share-port').value);
    const portEnd = Math.min(65535, portStart + 100);
    if (!host || !Number.isInteger(portStart) || portStart < 1024 || portStart > 65535) {
      notify('Choose a network interface and a port from 1024 to 65535.');
      return;
    }
    try {
      const result = await request<{ url: string; port: number; reachability: 'unverified' }>(
        `/api/sessions/${encodeURIComponent(session.sessionId)}/share`, 'POST', { host, portStart, portEnd });
      sharing = true;
      shareUrl = result.url;
      shareViewers = [];
      dialog('share-dialog').close();
      drawPresenter();
    } catch (error) { errorNotice(error); }
  });
  $('end').addEventListener('click', () => {
    if (!session) return;
    const marked = Boolean(session.hasMarks || session.snapshot.overlay?.strokes?.length);
    $('end-export-pdf').hidden = !marked;
    $('end-export-html').hidden = !marked;
    $('end-keep-ink').hidden = !marked;
    text('end-warning', marked
      ? 'Audience windows will stop receiving updates. Export or keep annotated slides now, or end to discard live ink.'
      : 'Audience windows will stop receiving updates.');
    dialog('end-dialog').showModal();
  });
  const finishPresentation = async (saveMarks: boolean): Promise<void> => {
    if (!session) return;
    let alreadyStopped = false;
    try {
      await request(`/api/sessions/${encodeURIComponent(session.sessionId)}`, 'DELETE',
        saveMarks ? { saveMarks: true, discardMarks: true } : { discardMarks: true });
    } catch (error) {
      if (error instanceof ApiError && error.status === 404 && error.message === 'Presentation not found') {
        alreadyStopped = true;
      } else { errorNotice(error); return; }
    }
    presenterStreamAbort?.abort();
    presenterStreamAbort = null;
    if (activeRecorder && activeRecorder.state !== 'inactive') {
      activeRecorder.stop();
    }
    rehearsalState = pauseRehearsal(rehearsalState, Date.now());
    lastUpNextKey = '';
    session = null;
    sharing = false;
    shareUrl = '';
    shareViewers = [];
    tool = null;
    dialog('end-dialog').close();
    show('editor');
    text('page-title', compiled?.title || 'Editor');
    updateEditor();
    if (alreadyStopped) notify('Presentation is no longer active. Returned to the editor.');
    else if (saveMarks) notify('Saved ink annotations to disk and ended presentation.');
  };
  $('end-keep-ink').addEventListener('click', () => { void finishPresentation(true); });
  $('confirm-end').addEventListener('click', () => { void finishPresentation(false); });
  document.addEventListener('keydown', event => {
    if (page === 'editor' && (event.ctrlKey || event.metaKey) && !event.altKey) {
      const lower = event.key.toLowerCase();
      const inOtherInput = event.target instanceof HTMLElement &&
        event.target !== sourceInput &&
        Boolean(event.target.closest('input, select, [contenteditable]'));
      if (!inOtherInput && (lower === 'y' || (event.shiftKey && lower === 'z'))) {
        event.preventDefault();
        applyEditorHistory('redo');
        return;
      }
      if (!inOtherInput && !event.shiftKey && lower === 'z') {
        event.preventDefault();
        applyEditorHistory('undo');
        return;
      }
      if (event.shiftKey && lower === 'g') {
        event.preventDefault();
        if (view === 'source') setView('split');
        sorterGrid = !sorterGrid;
        updateEditor();
        return;
      }
    }
    if (page === 'editor' && (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey) {
      if (event.key.toLowerCase() === 'b') {
        event.preventDefault();
        setOutlineHidden(!outlineHidden);
        return;
      }
      if (event.key.toLowerCase() === 'f') {
        event.preventDefault();
        setFindBarOpen(true, false);
        return;
      }
      if (event.key.toLowerCase() === 'h') {
        event.preventDefault();
        setFindBarOpen(true, true);
        return;
      }
      if (event.key === '\\') {
        event.preventDefault();
        setView(view === 'source' ? 'split' : 'source');
        return;
      }
    }
    presenterKeys(event);
  });
  document.addEventListener('click', event => {
    const anchor = (event.target as Element | null)?.closest('a');
    if (!anchor) return;
    if (anchor.classList.contains('slide-invalid-link')) {
      event.preventDefault();
      return;
    }
    const targetId = anchor.dataset.slideJump;
    if (!targetId) return;
    event.preventDefault();
    if (page === 'presentation' && session) {
      if (session.snapshot.stage.slides.some(item => item.id === targetId)) {
        void sendEvent('jump', { slideId: targetId });
      }
    } else if (page === 'editor' && compiled?.slides.some(item => item.id === targetId)) {
      selectSlide(targetId);
    }
  });
  window.addEventListener('beforeunload', event => {
    if (isDirty() || session) { event.preventDefault(); event.returnValue = ''; }
  });
  $('timer-pause').addEventListener('click', () => { timerState = toggleTimerPause(timerState, Date.now()); drawTimer(); });
  $('timer-reset').addEventListener('click', () => { timerState = resetTimer(timerState, Date.now()); drawTimer(); });
  $<HTMLSelectElement>('timer-target').addEventListener('change', event => {
    timerState = setTimerTarget(timerState, Number((event.currentTarget as HTMLSelectElement).value));
    drawTimer();
  });
  $('kiosk-auto').addEventListener('click', () => {
    autoAdvanceEnabled = !autoAdvanceEnabled;
    slideEnteredAt = Date.now();
    $('kiosk-auto').setAttribute('aria-pressed', String(autoAdvanceEnabled));
  });
  $('timer-clock').addEventListener('click', () => { timerState = toggleTimerClock(timerState); drawTimer(); });
  setInterval(() => {
    if (page !== 'presentation' || !session) return;
    drawTimer();
    if (autoAdvanceEnabled && !timerState.paused && !eventPending) {
      const snap = session.snapshot;
      const curSlide = currentSlide(snap);
      const sec = resolveAutoAdvanceDuration(curSlide?.duration, snap.stage.master?.duration) ?? 10;
      if (Date.now() - slideEnteredAt >= sec * 1000) {
        slideEnteredAt = Date.now();
        const move = resolveNextAutoStep(snap.stage.slides, snap.slideId, snap.step, snap.stage.master?.loop === true);
        if (move?.action === 'next') void sendEvent('next');
        else if (move?.action === 'jump') void sendEvent('jump', { slideId: move.slideId });
        else { autoAdvanceEnabled = false; $('kiosk-auto').setAttribute('aria-pressed', 'false'); }
      }
    }
    pollTicks = (pollTicks + 1) % 3;
    if (sharing && pollTicks === 0) void refreshViewers();
  }, 1000);
}

function drawTimer(now = Date.now()): void {
  const secs = elapsedSeconds(timerState, now);
  const timerEl = $('timer');
  timerEl.textContent = formatElapsed(secs);
  timerEl.dataset.pace = timerPace(secs, timerState.targetMinutes);
  const pauseBtn = $<HTMLButtonElement>('timer-pause');
  pauseBtn.textContent = timerState.paused ? 'Resume' : 'Pause';
  pauseBtn.setAttribute('aria-pressed', String(timerState.paused));
  const clockBtn = $<HTMLButtonElement>('timer-clock');
  clockBtn.setAttribute('aria-pressed', String(timerState.showClock));
  const wallEl = $('wall-clock');
  wallEl.hidden = !timerState.showClock;
  if (timerState.showClock) wallEl.textContent = formatWallClock(new Date(now));

  if (session) {
    const isRecording = Boolean(activeRecorder && activeRecorder.state !== 'inactive');
    const tagEl = $('rehearsal-status-tag');
    tagEl.textContent = isRecording ? 'Recording' : rehearsalState.active ? 'Timing' : 'Idle';
    const toggleBtn = $<HTMLButtonElement>('rehearse-toggle');
    toggleBtn.textContent = rehearsalState.active ? 'Pause splits' : 'Start splits';
    toggleBtn.setAttribute('aria-pressed', String(rehearsalState.active));
    const recBtn = $<HTMLButtonElement>('record-webm-toggle');
    recBtn.textContent = isRecording ? 'Stop .webm' : 'Record .webm';
    recBtn.setAttribute('aria-pressed', String(isRecording));
    const titles: Record<string, string> = {};
    for (const sl of session.snapshot.stage.slides) titles[sl.id] = sl.title || sl.id;
    const summary = snapshotRehearsalSplits(rehearsalState, titles, now);
    $<HTMLButtonElement>('rehearse-apply').disabled = !summary.splits.some(sp => sp.elapsedMs >= 500);
    if ($<HTMLDetailsElement>('presenter-rehearsal').open) {
      const listEl = $('rehearsal-splits');
      listEl.replaceChildren();
      for (const split of summary.splits) {
        const li = document.createElement('li');
        li.className = split.isCurrent ? 'rehearsal-split-active' : '';
        const nameSpan = document.createElement('span');
        nameSpan.textContent = split.title;
        const durSpan = document.createElement('strong');
        durSpan.textContent = `${split.formatted} (${split.seconds}s)`;
        li.append(nameSpan, durSpan);
        listEl.append(li);
      }
    }
  }
}

async function init(): Promise<void> {
  wire();
  try {
    const initialDeckId = await launch();
    authorizeProfileRequests();
    await startRemoteProfiles();
    const response = await loadBootstrap();
    token = response.token;
    library = response.library;
    if (response.templates) populateTemplates(response.templates);
    $('dev-mode').hidden = response.devMode !== true;
    const hosts = $<HTMLSelectElement>('share-host');
    hosts.replaceChildren(...(response.interfaces ?? []).map(address => new Option(address, address)));
    if (!hosts.options.length) hosts.add(new Option('No LAN interface found', ''));
    $<HTMLButtonElement>('start-share').disabled = !hosts.value;
    renderLibrary();
    if (initialDeckId && library.some(item => item.id === initialDeckId)) {
      await openDeck(initialDeckId);
    } else {
      show('library');
    }
  } catch (error) {
    show('library');
    $<HTMLButtonElement>('create').disabled = true;
    $<HTMLButtonElement>('open').disabled = true;
    status(`Unable to load library: ${message(error)}`, true);
  }
}

void init();
