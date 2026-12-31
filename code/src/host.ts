import { MAX_RESTORE_BYTES } from '@web-kit/profiles/server';
import { createHash, randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { envHostPort, isProxyHost } from './app-env';
import { publicAssetPath } from './asset-path';
import { compileDeck } from './deck';
import { createDeck, deckDirectory, deleteDeck, duplicateDeck, featureTourDeckId, filenameTitle, grantDeck, LibraryError, libraryRoot, listDecks, listTemplates, openDeck, readDeckBaseline, removeDeck, renameDeck, resolveStarterContent, saveDeck } from './library';
import { checkAssetAtDirectory, lintDeck } from './lint';
import { current, roots, runInProfile, stat } from './profile-fs';
import { createProfiles } from './profiles';
import { clearSavedTalkMarks, createTalk, endTalk, event, getOwnTalk, getTalk, localAudienceStream, persistTalkMarks, presenterStream, privateState, publicState, publicViewers, restoreTalkMarks, setPointer, setViewport, shareOptions, startShare, stopShare, talkAssetResponse, type Talk } from './session';
import { exportDeckArtifact, exportTalkArtifact, type ExportFormat, type ExportOptions } from './export';
import { normalizeExportPassphrase } from './encrypted-export';
import { isValidPdfLayout } from './handouts';
import { catalogSnapshot, catalogStamp, catalogUrl } from './runtime-data';
import { presenterSession, publicSnapshot, renderDeck } from './presentation-model';
import { extractImportableSlides, importSlideBlocksIntoSource, rewriteSlideBlockAssets } from './reuse-slides';
import { hasUiAssets, readFeatureTourBundle, readLeakMonShowcaseBundle, readPublicDistAsset } from './runtime-assets';
import { assetResponse, copyDeckAssetsForImport, ensureSampleImage, readDeckAsset, sampleImageResponse } from './sample-image';
import { sampleImageUrl } from './sample-image-reference';

export interface RouterOptions {
  requireTicket?: boolean;
  launchTicket?: string;
  ticketExpiresAt?: number;
  initialDeckId?: string;
}

/** Swaps the launch ticket for the owner token before a profile is open, so a lock screen cannot outlast it. */
const launchPath = '/api/launch';
const ownerToken = randomBytes(32).toString('base64url');
const editorAssetBase = (id: string) => `/api/deck-assets/${current().assetToken}/${encodeURIComponent(id)}`;
const publicTalkAssetBase = (talk: Talk) => `/api/public/${talk.id}/assets/${talk.assetToken}`;

function rejectCrossSite(request: Request): void {
  const site = request.headers.get('sec-fetch-site');
  if (site && site !== 'same-origin' && site !== 'none') throw new LibraryError(403, 'Cross-site request rejected');
}

async function compileWithLint(text: string, id?: string) {
  const title = id === undefined ? undefined : await filenameTitle(id);
  const deckDir = id === undefined ? undefined : await deckDirectory(id);
  const { compilation, diagnostics } = await lintDeck(text, {
    filenameTitle: title,
    checkAsset: deckDir ? rel => checkAssetAtDirectory(deckDir, rel) : undefined,
  });
  return {
    deck: compilation.deck ? renderDeck(compilation.deck, id ? editorAssetBase(id) : undefined, true) : null,
    diagnostics,
  };
}

async function body(request: Request): Promise<Record<string, unknown>> {
  if (request.headers.get('Content-Type')?.split(';')[0] !== 'application/json') throw new LibraryError(415, 'Expected application/json');
  const reader = request.body?.getReader();
  if (!reader) throw new LibraryError(400, 'Missing request body');
  const chunks: Uint8Array[] = [];
  let length = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > 2_100_000) { await reader.cancel(); throw new LibraryError(413, 'Request too large'); }
    chunks.push(value);
  }
  let data: unknown;
  try { data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks))); }
  catch { throw new LibraryError(400, 'Invalid JSON body'); }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new LibraryError(400, 'Expected JSON object');
  return data as Record<string, unknown>;
}

async function tourFileExists(name: string): Promise<boolean> {
  try { return (await stat(join(roots().featureToursRoot, name))).isFile(); }
  catch (error) {
    if (error instanceof Error && 'code' in error && ['ENOENT', 'ENOTDIR'].includes(String(error.code))) return false;
    throw error;
  }
}

async function installBundledTour(options: {
  baseName: string;
  readText: () => Promise<string | null>;
  legacyHash?: string;
  prepareAssets?: () => Promise<void>;
}): Promise<{ id: string }> {
  const filename = `${options.baseName}.mdx`;
  const text = await options.readText();
  if (!text) throw new LibraryError(500, `${options.baseName} is missing from the application`);
  const normalize = (value: string) => value.replace(/\r\n/g, '\n');
  const hash = (value: string) => createHash('sha256').update(value).digest('hex');
  const current = normalize(text);
  const bundleHash = hash(current);
  const marker = `  # Bundled feature tour: ${bundleHash}`;
  const installText = text.replace(/^(slides:\r?\n)/m, `$1${marker}${text.includes('\r\n') ? '\r\n' : '\n'}`);
  if (installText === text || !compileDeck(installText).deck) {
    throw new LibraryError(500, `Bundled ${options.baseName} is invalid`);
  }
  const markerLine = /^(---\nslides:\n)  # Bundled feature tour: ([a-f0-9]{64})\n/;
  const edition = (value: string) => markerLine.exec(value)?.[2];
  const unchanged = (value: string) => {
    const originalHash = edition(value);
    return originalHash ? hash(value.replace(markerLine, '$1')) === originalHash
      : value === current || (options.legacyHash !== undefined && hash(value) === options.legacyHash);
  };
  const escapedBase = options.baseName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const namePattern = new RegExp(`^${escapedBase}(?:-\\d+)?\\.mdx?$`);
  const tours = (await listDecks())
    .filter(entry => entry.kind === 'tour' && !entry.missing &&
      namePattern.test(entry.name) &&
      entry.path === join(roots().featureToursRoot, entry.name))
    .sort((a, b) => Number(/-(\d+)\.mdx?$/.exec(b.name)?.[1] ?? 1) -
      Number(/-(\d+)\.mdx?$/.exec(a.name)?.[1] ?? 1));
  const installed = await Promise.all(tours.map(async tour => {
    const opened = await openDeck(tour.id);
    return { id: tour.id, revision: opened.revision, text: normalize(opened.text) };
  }));
  const canonicalId = featureTourDeckId(filename);
  const currentTour = installed.find(tour => edition(tour.text) === bundleHash || tour.text === current);
  const reusable = installed.find(tour => tour.id === canonicalId && unchanged(tour.text))
    ?? currentTour
    ?? installed.find(tour => unchanged(tour.text));
  await ensureSampleImage();
  await options.prepareAssets?.();
  if (reusable) {
    let id = reusable.id;
    let revision = reusable.revision;
    const unedited = unchanged(reusable.text);
    if (unedited && reusable.text !== normalize(installText)) {
      revision = (await saveDeck(id, revision, installText)).revision;
    }
    if (unedited && id !== canonicalId && !(await tourFileExists(filename))) {
      id = (await renameDeck(id, filename, revision)).id;
    }
    for (const tour of installed) {
      if (tour.id !== reusable.id && unchanged(tour.text)) {
        await deleteDeck(tour.id, tour.revision, true);
      }
    }
    return { id };
  }
  let candidate = filename;
  for (let number = 2; await tourFileExists(candidate); number++) {
    candidate = `${options.baseName}-${number}.mdx`;
  }
  const created = await createDeck(candidate, installText, 'tour');
  return { id: created.id };
}

async function featureTour(): Promise<{ id: string }> {
  return installBundledTour({
    baseName: 'Slides-Feature-Tour',
    readText: readFeatureTourBundle,
    legacyHash: '2ff5e8455502b2ab1611339d59f442f51888ba74fa687e25543ffb9d8bdd5a4b',
  });
}

async function leakMonShowcase(): Promise<{ id: string }> {
  return installBundledTour({
    baseName: 'LeakMon-Evolution-Journey',
    readText: readLeakMonShowcaseBundle,
  });
}

function requireString(data: Record<string, unknown>, key: string): string {
  if (typeof data[key] !== 'string') throw new LibraryError(400, `${key} must be text`);
  return data[key];
}

const allowedExportFormats = new Set<ExportFormat>(['html', 'pdf', 'png', 'jpg', 'svg', 'webm', 'gif']);

function parseExportRequest(data: Record<string, unknown>): ExportOptions {
  if (typeof data.format !== 'string' || !allowedExportFormats.has(data.format as ExportFormat)) {
    throw new LibraryError(400, 'Export format must be html, pdf, png, jpg, svg, webm, or gif');
  }
  if (data.revealMode !== undefined && data.revealMode !== 'final' && data.revealMode !== 'steps') {
    throw new LibraryError(400, 'Reveal mode must be final or steps');
  }
  if (data.slideId !== undefined && (typeof data.slideId !== 'string' || !/^[A-Za-z][\w-]*$/.test(data.slideId))) {
    throw new LibraryError(400, 'Invalid slideId');
  }
  if (data.pdfLayout !== undefined && !isValidPdfLayout(data.pdfLayout)) {
    throw new LibraryError(400, 'Invalid pdfLayout');
  }
  if (
    data.frameDelayMs !== undefined &&
    (typeof data.frameDelayMs !== 'number' || !Number.isFinite(data.frameDelayMs) || data.frameDelayMs < 200 || data.frameDelayMs > 15_000)
  ) {
    throw new LibraryError(400, 'frameDelayMs must be between 200 and 15000');
  }
  let passphrase: string | undefined;
  try {
    passphrase = normalizeExportPassphrase(data.passphrase);
  } catch (err) {
    throw new LibraryError(400, err instanceof Error ? err.message : 'Invalid passphrase');
  }
  return {
    format: data.format as ExportFormat,
    revealMode: data.revealMode === 'steps' ? 'steps' : 'final',
    includeMarks: data.includeMarks !== false,
    ...(typeof data.slideId === 'string' ? { slideId: data.slideId } : {}),
    ...(isValidPdfLayout(data.pdfLayout) ? { pdfLayout: data.pdfLayout } : {}),
    ...(passphrase ? { passphrase } : {}),
    ...(typeof data.frameDelayMs === 'number' ? { frameDelayMs: Math.round(data.frameDelayMs) } : {}),
  };
}

function artifactDownloadResponse(artifact: { bytes: Uint8Array<ArrayBuffer>; mime: string; filename: string }): Response {
  return new Response(artifact.bytes, {
    headers: {
      'Content-Type': artifact.mime,
      'Content-Disposition': `attachment; filename="${artifact.filename}"`,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

function response(data: unknown, status = 200): Response {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
}

function creationName(input: string): { title: string; filename: string } {
  const name = input.trim();
  const extension = /\.(md|mdx)$/i.exec(name)?.[0];
  if (!extension && /\.[A-Za-z0-9]+$/.test(name)) throw new LibraryError(400, 'Deck filenames must end in .md or .mdx');
  const title = extension ? name.slice(0, -extension.length).trim() : name;
  if (!title || title.length > 120 || !/^[\w][\w .-]*$/.test(title)) {
    throw new LibraryError(400, 'Enter a title using letters, numbers, spaces, hyphens, underscores or dots');
  }
  return { title, filename: `${title.replace(/ +/g, '-')}${extension ?? '.mdx'}` };
}

async function libraryWithAssets() {
  return (await listDecks()).map(entry => entry.cover
    ? { ...entry, cover: { ...entry.cover, assetBase: editorAssetBase(entry.id) } }
    : entry);
}

function ownerRouter(port: number, options?: RouterOptions) {
  let ticketConsumed = false;
  /** The launch ticket works once, for a short time. */
  const redeemTicket = (request: Request): boolean => {
    const presentedTicket = request.headers.get('X-Slides-Ticket');
    if (!presentedTicket || ticketConsumed || presentedTicket !== options?.launchTicket) return false;
    if (Date.now() > (options.ticketExpiresAt ?? Infinity)) return false;
    ticketConsumed = true;
    return true;
  };
  return async (request: Request): Promise<Response> => {
    try {
      const url = new URL(request.url);
      const hostOk = request.headers.get('host') === `127.0.0.1:${port}` &&
        (!request.headers.has('origin') || request.headers.get('origin') === `http://127.0.0.1:${port}`);
      if (!hostOk && !isProxyHost(request.headers.get('host'), request.headers.get('origin'))) {
        throw new LibraryError(403, 'Invalid host or origin');
      }
      const path = url.pathname;
      if (path === catalogUrl && (request.method === 'GET' || request.method === 'HEAD')) {
        const etag = `"${Bun.hash(catalogStamp()).toString(36)}"`;
        const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache', ETag: etag, 'X-Content-Type-Options': 'nosniff' };
        if (request.headers.get('if-none-match') === etag) return new Response(null, { status: 304, headers });
        return new Response(request.method === 'HEAD' ? null : JSON.stringify(catalogSnapshot()), { headers });
      }
      if (path === sampleImageUrl && (request.method === 'GET' || request.method === 'HEAD')) {
        rejectCrossSite(request);
        return await sampleImageResponse(request.method);
      }
      if (path.startsWith('/api/')) {
        if (path === launchPath && request.method === 'POST') {
          rejectCrossSite(request);
          if (!redeemTicket(request)) throw new LibraryError(403, 'Launch ticket required or expired');
          return response({ token: ownerToken, initialDeckId: options?.initialDeckId });
        }
        if (path === '/api/bootstrap' && request.method === 'GET') {
          let includeInitialDeck = Boolean(options?.initialDeckId);
          if (options?.requireTicket) {
            if (request.headers.get('X-Slides-Token') === ownerToken) includeInitialDeck = false;
            else if (!redeemTicket(request)) throw new LibraryError(403, 'Launch ticket required or expired');
          }
          const [library, templates] = await Promise.all([libraryWithAssets(), listTemplates()]);
          await ensureSampleImage();
          return response({
            token: ownerToken,
            library,
            templates,
            interfaces: shareOptions(),
            devMode: process.env.SLIDES_DEV_MODE === '1',
            ...(includeInitialDeck && options?.initialDeckId ? { initialDeckId: options.initialDeckId } : {}),
          });
        }
        const deckAssetMatch = /^\/api\/deck-assets\/([A-Za-z0-9_-]+)\/([A-Za-z0-9_-]+)\/(.+)$/.exec(path);
        if (deckAssetMatch && (request.method === 'GET' || request.method === 'HEAD')) {
          rejectCrossSite(request);
          if (deckAssetMatch[1] !== current().assetToken) throw new LibraryError(403, 'Owner asset token required');
          let relPath: string;
          try { relPath = deckAssetMatch[3].split('/').map(segment => decodeURIComponent(segment)).join('/'); }
          catch { throw new LibraryError(400, 'Invalid asset path'); }
          const asset = await readDeckAsset(deckAssetMatch[2], relPath);
          if (!asset) throw new LibraryError(404, 'Asset not found');
          return assetResponse(asset, request.method, request.headers.get('range'));
        }
        const talkAssetMatch = /^\/api\/public\/([a-f0-9-]+)\/assets\/([A-Za-z0-9_-]+)\/(.+)$/.exec(path);
        if (talkAssetMatch && (request.method === 'GET' || request.method === 'HEAD')) {
          rejectCrossSite(request);
          return talkAssetResponse(getTalk(talkAssetMatch[1]), talkAssetMatch[2], talkAssetMatch[3], request.method, request.headers.get('range'));
        }
        const audienceStreamMatch = /^\/api\/public\/([a-f0-9-]+)\/stream$/.exec(path);
        if (audienceStreamMatch && request.method === 'GET') {
          const talk = getTalk(audienceStreamMatch[1]);
          if (request.headers.get('X-Slides-Public') !== talk.localKey) throw new LibraryError(403, 'Audience key required');
          return localAudienceStream(talk, publicTalkAssetBase(talk), request);
        }
        const audienceMatch = /^\/api\/public\/([a-f0-9-]+)$/.exec(path);
        if (audienceMatch && request.method === 'GET') {
          const talk = getTalk(audienceMatch[1]);
          if (request.headers.get('X-Slides-Public') !== talk.localKey) throw new LibraryError(403, 'Audience key required');
          return response({ ...publicSnapshot(publicState(talk), publicTalkAssetBase(talk)), viewers: publicViewers(talk) });
        }
        if (request.headers.get('X-Slides-Token') !== ownerToken) throw new LibraryError(403, 'Owner token required');
        if (path === '/api/library' && request.method === 'GET') {
          const [library, templates] = await Promise.all([libraryWithAssets(), listTemplates()]);
          return response({ library, templates });
        }
        if (path === '/api/library' && request.method === 'POST') {
          const data = await body(request);
          if (data.action === 'create') {
            const { title, filename } = creationName(requireString(data, 'name'));
            const templateId = data.template === undefined ? undefined : requireString(data, 'template');
            const content = await resolveStarterContent(templateId, title);
            const created = await createDeck(filename, content);
            return response({ library: await libraryWithAssets(), templates: await listTemplates(), id: created.id }, 201);
          }
          if (data.action === 'demo') {
            if (data.demo !== undefined && data.demo !== 'feature-tour' && data.demo !== 'leakmon') {
              throw new LibraryError(400, 'Unknown demo deck');
            }
            const created = data.demo === 'leakmon' ? await leakMonShowcase() : await featureTour();
            return response({ library: await libraryWithAssets(), id: created.id }, 201);
          }
          if (data.action === 'open' || data.action === 'relink') {
            const granted = await grantDeck(requireString(data, 'path'), data.action === 'relink' ? requireString(data, 'id') : undefined);
            return response({ library: await libraryWithAssets(), id: granted.id });
          }
          if (data.action === 'remove') {
            await removeDeck(requireString(data, 'id'));
            return response({ library: await libraryWithAssets() });
          }
          throw new LibraryError(400, 'Unsupported library action');
        }
        const libraryMatch = /^\/api\/library\/([A-Za-z0-9_-]+)(?:\/(duplicate))?$/.exec(path);
        if (libraryMatch && libraryMatch[2] === 'duplicate' && request.method === 'POST') {
          const data = await body(request);
          return response(await duplicateDeck(libraryMatch[1], requireString(data, 'name')), 201);
        }
        if (libraryMatch && !libraryMatch[2] && request.method === 'PATCH') {
          const data = await body(request);
          return response(await renameDeck(libraryMatch[1], requireString(data, 'name'), requireString(data, 'baseRevision')));
        }
        if (libraryMatch && !libraryMatch[2] && request.method === 'DELETE') {
          const data = await body(request);
          return response(await deleteDeck(libraryMatch[1], requireString(data, 'baseRevision'), data.confirm === true));
        }
        const deckExportMatch = /^\/api\/decks\/([A-Za-z0-9_-]+)\/export$/.exec(path);
        if (deckExportMatch && request.method === 'POST') {
          const options = parseExportRequest(await body(request));
          return artifactDownloadResponse(await exportDeckArtifact(deckExportMatch[1], options));
        }
        const deckImportMatch = /^\/api\/decks\/([A-Za-z0-9_-]+)\/import-slides$/.exec(path);
        if (deckImportMatch && request.method === 'GET') {
          const targetId = deckImportMatch[1];
          await deckDirectory(targetId);
          const sourceDeckId = url.searchParams.get('sourceDeckId') ?? '';
          if (!sourceDeckId) throw new LibraryError(400, 'sourceDeckId query parameter is required');
          const [sourceDeck, fallback] = await Promise.all([openDeck(sourceDeckId), filenameTitle(sourceDeckId)]);
          const slides = extractImportableSlides(sourceDeck.text, fallback).map(({ rawBlock: _raw, ...summary }) => summary);
          return response({ sourceDeckId, title: sourceDeck.deck?.title ?? fallback, slides });
        }
        if (deckImportMatch && request.method === 'POST') {
          const targetId = deckImportMatch[1];
          await deckDirectory(targetId);
          const data = await body(request);
          const sourceDeckId = requireString(data, 'sourceDeckId');
          const targetText = requireString(data, 'targetText');
          const afterSlideId = data.afterSlideId === undefined ? undefined : requireString(data, 'afterSlideId');
          if (!Array.isArray(data.slideIds) || !data.slideIds.length || !data.slideIds.every(item => typeof item === 'string')) {
            throw new LibraryError(400, 'slideIds must be a non-empty array of slide IDs');
          }
          const wantedIds = new Set(data.slideIds as string[]);
          const [sourceDeck, fallback] = await Promise.all([openDeck(sourceDeckId), filenameTitle(sourceDeckId)]);
          const available = extractImportableSlides(sourceDeck.text, fallback);
          const chosen = available.filter(slide => wantedIds.has(slide.id));
          if (!chosen.length) throw new LibraryError(400, 'None of the requested slides were found in source deck');
          const allAssets = [...new Set(chosen.flatMap(slide => slide.referencedAssets))];
          const { copied, assetMap } = await copyDeckAssetsForImport(sourceDeckId, targetId, allAssets);
          const prepared = chosen.map(slide => ({
            id: slide.id,
            parentId: slide.parentId,
            rawBlock: Object.keys(assetMap).length ? rewriteSlideBlockAssets(slide.rawBlock, assetMap) : slide.rawBlock,
          }));
          const imported = importSlideBlocksIntoSource(targetText, prepared, afterSlideId);
          return response({ ...imported, copiedAssets: copied });
        }
        const deckBaselineMatch = /^\/api\/decks\/([A-Za-z0-9_-]+)\/baseline$/.exec(path);
        if (deckBaselineMatch && request.method === 'GET') {
          const targetParam = url.searchParams.get('target') ?? 'disk';
          if (targetParam !== 'disk' && targetParam !== 'head') {
            throw new LibraryError(400, 'target must be disk or head');
          }
          const baseline = await readDeckBaseline(deckBaselineMatch[1], targetParam);
          if (!baseline.available) {
            return response({ ...baseline, deck: null, diagnostics: [] });
          }
          return response({ ...baseline, ...(await compileWithLint(baseline.text, deckBaselineMatch[1])) });
        }
        const deckMatch = /^\/api\/decks\/([A-Za-z0-9_-]+)$/.exec(path);
        if (deckMatch && request.method === 'GET') {
          const opened = await openDeck(deckMatch[1]);
          return response({ ...opened, ...(await compileWithLint(opened.text, deckMatch[1])) });
        }
        if (deckMatch && request.method === 'PUT') {
          const data = await body(request);
          const text = requireString(data, 'text');
          const saved = await saveDeck(deckMatch[1], requireString(data, 'baseRevision'), text);
          return response({ ...saved, ...(await compileWithLint(text, deckMatch[1])) });
        }
        if (path === '/api/compile' && request.method === 'POST') {
          const data = await body(request);
          const text = requireString(data, 'text');
          const id = data.deckId === undefined ? undefined : requireString(data, 'deckId');
          return response(await compileWithLint(text, id));
        }
        if (path === '/api/sessions' && request.method === 'POST') {
          const data = await body(request);
          const talk = await createTalk(requireString(data, 'deckId'), requireString(data, 'revision'));
          return response(presenterSession(privateState(talk), publicTalkAssetBase(talk)), 201);
        }
        const talkMatch = /^\/api\/sessions\/([a-f0-9-]+)(?:\/(events|share|pointer|viewport|stream|export|annotations))?$/.exec(path);
        if (talkMatch) {
          const talk = getOwnTalk(talkMatch[1]);
          if (!talkMatch[2] && request.method === 'GET') return response(presenterSession(privateState(talk), publicTalkAssetBase(talk)));
          if (!talkMatch[2] && request.method === 'DELETE') {
            const data = await body(request);
            if (data.saveMarks === true) {
              await persistTalkMarks(talk);
              endTalk(talk, true);
            } else {
              endTalk(talk, data.discardMarks === true);
            }
            return response({ ended: true });
          }
          if (talkMatch[2] === 'annotations' && request.method === 'POST') {
            const data = await body(request);
            const action = requireString(data, 'action');
            if (action === 'save') await persistTalkMarks(talk);
            else if (action === 'load') await restoreTalkMarks(talk);
            else if (action === 'clear-saved') await clearSavedTalkMarks(talk);
            else throw new LibraryError(400, 'Unknown annotations action');
            return response(presenterSession(privateState(talk), publicTalkAssetBase(talk)));
          }
          if (talkMatch[2] === 'events' && request.method === 'POST') {
            event(talk, await body(request));
            return response(presenterSession(privateState(talk), publicTalkAssetBase(talk)));
          }
          if (talkMatch[2] === 'export' && request.method === 'POST') {
            const options = parseExportRequest(await body(request));
            return artifactDownloadResponse(await exportTalkArtifact(talk, options));
          }
          if (talkMatch[2] === 'pointer' && request.method === 'POST') {
            const data = await body(request);
            setPointer(talk, data.pointer ?? null);
            return response({ ok: true });
          }
          if (talkMatch[2] === 'viewport' && request.method === 'POST') {
            const data = await body(request);
            setViewport(talk, data.viewport ?? null);
            return response({ ok: true });
          }
          if (talkMatch[2] === 'stream' && request.method === 'GET') {
            return presenterStream(talk, request);
          }
          if (talkMatch[2] === 'share' && request.method === 'POST') {
            const data = await body(request);
            return response(startShare(talk, requireString(data, 'host'), data.portStart as number, data.portEnd as number));
          }
          if (talkMatch[2] === 'share' && request.method === 'DELETE') { stopShare(talk); return response({ sharing: false }); }
          if (talkMatch[2] === 'share' && request.method === 'GET') return response({ share: privateState(talk).share });
        }
        throw new LibraryError(404, 'API route not found');
      }
      if (request.method !== 'GET' && request.method !== 'HEAD') throw new LibraryError(405, 'Method not allowed');
      const asset = publicAssetPath(path);
      if (!asset) throw new LibraryError(404, 'Not found');
      const distAsset = await readPublicDistAsset(asset, request.headers.get('accept-encoding') ?? '');
      if (!distAsset) throw new LibraryError(404, 'Not found');
      const headers: Record<string, string> = {
        'Content-Type': distAsset.type,
        ETag: distAsset.etag,
        'Cache-Control': distAsset.immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
        Vary: 'Accept-Encoding',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'self'; connect-src 'self'; img-src 'self' data:; media-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
      };
      if (request.headers.get('if-none-match') === distAsset.etag) {
        return new Response(null, { status: 304, headers });
      }
      if (distAsset.encoding) headers['Content-Encoding'] = distAsset.encoding;
      return new Response(request.method === 'HEAD' ? null : distAsset.body, { headers });
    } catch (error) {
      if (error instanceof LibraryError) return response({ error: error.message, details: error.details }, error.status);
      if (error instanceof Error && 'code' in error && ['ENOENT', 'ENOTDIR'].includes(String(error.code))) return response({ error: 'File not found' }, 404);
      if (error instanceof Error && 'code' in error && String(error.code) === 'EEXIST') return response({ error: 'Deck already exists' }, 409);
      console.error('Host request failed:', error);
      return response({ error: 'Host request failed' }, 500);
    }
  };
}

/**
 * Public routes (audience pages, talk assets, UI files) never touch a
 * profile, so they work while it is locked or without its cookie. Everything else, including the
 * profile API, runs inside the caller's profile.
 */
export function privateRouter(port: number, options?: RouterOptions) {
  const route = ownerRouter(port, options);
  let profiles: ReturnType<typeof createProfiles> | undefined;
  return async (request: Request): Promise<Response> => {
    const { pathname } = new URL(request.url);
    const needsProfile = pathname.startsWith('/api/') && !pathname.startsWith('/api/public/')
      && pathname !== launchPath && pathname !== sampleImageUrl;
    if (!needsProfile) return route(request);
    // Same host and origin rules as the owner routes; the profile package then applies its own.
    const host = request.headers.get('host');
    const origin = request.headers.get('origin');
    const hostOk = host === `127.0.0.1:${port}` && (origin === null || origin === `http://127.0.0.1:${port}`);
    if (!hostOk && !isProxyHost(host, origin)) return response({ error: 'Invalid host or origin' }, 403);
    // The profile API is answered by the package, so the owner routes never see it to check it.
    const isProfileApi = pathname === '/api/profiles' || pathname.startsWith('/api/profiles/');
    if (options?.requireTicket && isProfileApi && request.headers.get('X-Slides-Token') !== ownerToken) {
      return response({ error: 'Owner token required' }, 403);
    }
    try {
      const open = await (profiles ??= createProfiles());
      return await open.handle(request, context => runInProfile(context, () => route(request)));
    } catch (error) {
      console.error('Host request failed:', error);
      return response({ error: 'Host request failed' }, 500);
    }
  };
}

export function startHost(port = 0, options?: RouterOptions) {
  let router: ReturnType<typeof privateRouter>;
  const server = Bun.serve({ hostname: process.env.HOST ?? '127.0.0.1', port, idleTimeout: 30, maxRequestBodySize: MAX_RESTORE_BYTES, fetch(request: Request): Promise<Response> { return router(request); } });
  if (!server.port) throw new Error('Owner listener has no port');
  router = privateRouter(server.port, options);
  return server;
}

if (import.meta.main) {
  if (process.env.SLIDES_DEV_MODE !== '1' && !(await hasUiAssets())) {
    throw new Error('Static UI missing; run bun run build from the code directory first.');
  }
  const port = process.env.SLIDES_DEV_MODE === '1' ? Number(process.env.SLIDES_DEV_API_PORT) : Number(process.env.PORT ?? envHostPort() ?? 0);
  if (process.env.SLIDES_DEV_MODE === '1' && (!Number.isInteger(port) || port < 1024 || port > 65535)) {
    throw new Error('Invalid development API port.');
  }
  await listDecks();
  await ensureSampleImage(libraryRoot);
  const server = startHost(port);
  console.log(`Local Slides: http://127.0.0.1:${server.port}`);
}
