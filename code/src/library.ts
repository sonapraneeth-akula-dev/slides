import { execFile as execFileCb } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { basename, dirname, isAbsolute, join, parse, relative, resolve, sep } from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFileCb);
import { compileDeck, playableDeck, type DocumentMeta } from './deck';
import {
  copyFile, current, link, lstat, mkdir, open, overriddenRoot, readFile, readdir, realpath, rename, roots, stat, unlink,
} from './profile-fs';
import { renderDeck } from './presentation-model';
import type { Slide as RenderedSlide } from './render';
import { setDeckTitle } from './source-edit';
import { builtInTemplates, isBuiltInTemplateId, renderStarterTemplate, type DeckTemplateOption } from './templates';

export interface DeckCoverPreview {
  readonly title: string;
  readonly theme: string;
  readonly master: Record<string, unknown>;
  readonly slide: RenderedSlide;
  readonly assetBase?: string;
}

// The roots, locks and fs below belong to the profile serving the current request (see profile-fs.ts).
export { defaultLibraryRoot, featureToursRoot, libraryRoot, presentationsRoot, templatesRoot } from './profile-fs';
const extensions = new Set(['.md', '.mdx']);
const indexPath = () => join(roots().libraryRoot, '.slides-library.json');
type Catalog = { entries: Record<string, string>; hidden: string[] };

export async function hasSymlink(target: string): Promise<boolean> {
  const resolved = resolve(target);
  const canonical = await realpath(resolved);
  if (canonical === resolved) return false;
  const { verifiedAncestors } = current();
  const systemPrefix = dirname(roots().libraryRoot);
  const { root } = parse(resolved);
  let ancestor = root;
  for (const segment of resolved.slice(root.length).split(sep).filter(Boolean)) {
    ancestor = join(ancestor, segment);
    if (verifiedAncestors.has(ancestor)) continue;
    if ((await lstat(ancestor)).isSymbolicLink()) return true;
    if (ancestor === systemPrefix || systemPrefix.startsWith(`${ancestor}${sep}`)) {
      verifiedAncestors.add(ancestor);
    }
  }
  return false;
}
// A protected profile's index must not hold machine paths, or restoring it elsewhere would break every entry.
function fromStored(value: Catalog): Catalog {
  if (!current().protected) return value;
  const { libraryRoot } = roots();
  return { ...value, entries: Object.fromEntries(Object.entries(value.entries).map(([id, path]) =>
    [id, isAbsolute(path) ? path : join(libraryRoot, ...path.split('/'))])) };
}
function toStored(value: Catalog): string {
  if (!current().protected) return JSON.stringify(value);
  const { libraryRoot } = roots();
  return JSON.stringify({ ...value, entries: Object.fromEntries(Object.entries(value.entries).map(([id, path]) =>
    [id, within(libraryRoot, path) ? relative(libraryRoot, path).split(sep).join('/') : path])) });
}
async function catalogAt(path: string): Promise<Catalog> {
  let content: string;
  try { content = await readFile(path, 'utf8'); }
  catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return { entries: {}, hidden: [] };
    throw error;
  }
  const value: unknown = JSON.parse(content);
  if (!value || typeof value !== 'object' || !('entries' in value) || !('hidden' in value) ||
      !value.entries || typeof value.entries !== 'object' || Array.isArray(value.entries) ||
      !Array.isArray(value.hidden) ||
      !Object.entries(value.entries).every(([id, path]) => /^[A-Za-z0-9_-]+$/.test(id) && typeof path === 'string') ||
      !value.hidden.every(id => typeof id === 'string')) throw new LibraryError(500, 'Invalid library index');
  return fromStored(value as Catalog);
}
async function catalog(): Promise<Catalog> { return catalogAt(indexPath()); }

export async function migrateLegacyLibrary(legacyRoot: string, destination: string): Promise<void> {
  legacyRoot = resolve(legacyRoot);
  destination = resolve(destination);
  if (legacyRoot === destination) return;
  const marker = join(destination, '.legacy-library-imported');
  try { await stat(marker); return; }
  catch (error) { if (!(error instanceof Error) || !('code' in error) || error.code !== 'ENOENT') throw error; }
  let legacyIsSymlink: boolean;
  try { legacyIsSymlink = await hasSymlink(legacyRoot); }
  catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return;
    throw error;
  }
  if (legacyIsSymlink) throw new LibraryError(403, 'Legacy library is a symlink; import it manually');
  const previous = await catalogAt(join(legacyRoot, '.slides-library.json'));
  const current = await catalogAt(join(destination, '.slides-library.json'));
  const files = new Map<string, string>();
  async function walk(dir: string, depth: number): Promise<void> {
    if (depth > 8) return;
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) await walk(path, depth + 1);
      else if (entry.isFile() && extensions.has(entry.name.slice(entry.name.lastIndexOf('.')).toLowerCase())) {
        files.set(path, join(destination, relative(legacyRoot, path)));
      }
    }
  }
  await walk(legacyRoot, 0);
  const merged: Catalog = { entries: { ...current.entries }, hidden: [...current.hidden] };
  for (const [id, path] of Object.entries(previous.entries)) {
    const target = files.get(path) ?? path;
    if (merged.entries[id] && merged.entries[id] !== target) {
      throw new LibraryError(409, `Library entry conflict during import: ${id}`);
    }
    if (!merged.entries[id]) {
      merged.entries[id] = target;
      if (previous.hidden.includes(id)) merged.hidden.push(id);
    }
  }
  for (const [source, target] of files) {
    try {
      const existing = await readFile(target);
      if (!(await readFile(source)).equals(existing)) throw new LibraryError(409, `Deck already exists with different contents: ${target}`);
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') continue;
      throw error;
    }
  }
  await mkdir(destination, { recursive: true });
  for (const [source, target] of files) {
    await mkdir(dirname(target), { recursive: true });
    try { await copyFile(source, target, constants.COPYFILE_EXCL); }
    catch (error) {
      if (!(error instanceof Error) || !('code' in error) || error.code !== 'EEXIST' ||
          !(await readFile(source)).equals(await readFile(target))) throw error;
    }
  }
  const temp = join(destination, `.slides-library.${randomUUID()}.tmp`);
  try { await writeIndex(temp, JSON.stringify(merged)); await rename(temp, join(destination, '.slides-library.json')); }
  catch (error) { await unlink(temp).catch(() => {}); throw error; }
  await writeIndex(marker, legacyRoot);
}

function within(root: string, path: string): boolean {
  const subpath = relative(root, path);
  return !!subpath && subpath !== '..' && !subpath.startsWith(`..${sep}`) && !isAbsolute(subpath);
}

export function featureTourDeckId(name: string): string {
  return deckId(join('feature-tours', name));
}

export async function organizeLibrary(
  root = roots().libraryRoot, userRoot = roots().presentationsRoot, toursRoot = roots().featureToursRoot
): Promise<void> {
  await mkdir(root, { recursive: true });
  await mkdir(userRoot, { recursive: true });
  await mkdir(toursRoot, { recursive: true });
  if (await hasSymlink(userRoot) || await hasSymlink(toursRoot)) {
    throw new LibraryError(403, 'Presentation storage must not be a symlink');
  }
  const moves: Array<{ source: string; target: string; id: string }> = [];
  async function walk(dir: string, depth: number): Promise<void> {
    if (depth > 8) return;
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (path !== userRoot && path !== toursRoot && path !== join(root, 'assets')) await walk(path, depth + 1);
      } else if (entry.isFile() && extensions.has(entry.name.slice(entry.name.lastIndexOf('.')).toLowerCase())) {
        const name = relative(root, path);
        const tour = /^Slides-Feature-Tour(?:-\d+)?\.mdx?$/.test(entry.name);
        moves.push({
          source: path,
          target: join(tour ? toursRoot : userRoot, name),
          id: tour ? featureTourDeckId(name) : deckId(name)
        });
      }
    }
  }
  await walk(root, 0);
  if (!moves.length) return;
  const existing = await catalogAt(join(root, '.slides-library.json'));
  for (const move of moves) {
    try {
      const file = await lstat(move.target);
      if (!file.isFile() || !(await readFile(move.source)).equals(await readFile(move.target))) {
        throw new LibraryError(409, `Presentation already exists with different contents: ${move.target}`);
      }
    } catch (error) {
      if (!(error instanceof Error) || !('code' in error) || error.code !== 'ENOENT') throw error;
    }
    for (const [id, path] of Object.entries(existing.entries)) {
      if (path !== move.source || id === move.id) continue;
      if (existing.entries[move.id] && existing.entries[move.id] !== move.target) {
        throw new LibraryError(409, `Library entry conflict during organization: ${move.id}`);
      }
    }
  }
  for (const move of moves) {
    await mkdir(dirname(move.target), { recursive: true });
    if (await hasSymlink(dirname(move.target))) {
      throw new LibraryError(403, 'Presentation destination must not be a symlink');
    }
    try { await copyFile(move.source, move.target, constants.COPYFILE_EXCL); }
    catch (error) {
      if (!(error instanceof Error) || !('code' in error) || error.code !== 'EEXIST') throw error;
      const file = await lstat(move.target);
      if (!file.isFile() || !(await readFile(move.source)).equals(await readFile(move.target))) throw error;
    }
    if (!(await readFile(move.source)).equals(await readFile(move.target))) {
      throw new LibraryError(409, `Presentation changed while being organized: ${move.source}`);
    }
  }
  for (const move of moves) {
    for (const [id, path] of Object.entries(existing.entries)) {
      if (path !== move.source) continue;
      delete existing.entries[id];
      existing.entries[move.id] = move.target;
      if (id !== move.id && existing.hidden.includes(id)) {
        existing.hidden = existing.hidden.filter(item => item !== id);
        existing.hidden.push(move.id);
      }
    }
  }
  const index = join(root, '.slides-library.json');
  const temp = `${index}.${randomUUID()}.tmp`;
  try { await writeIndex(temp, toStored(existing)); await rename(temp, index); }
  catch (error) { await unlink(temp).catch(() => {}); throw error; }
  for (const move of moves) {
    if (!(await readFile(move.source)).equals(await readFile(move.target))) {
      throw new LibraryError(409, `Presentation changed while being organized: ${move.source}`);
    }
    await unlink(move.source);
  }
}

function prepareLibrary(): Promise<void> {
  const context = current();
  return context.migration ??= (async () => {
    if (!overriddenRoot && !context.protected) await migrateLegacyLibrary(join(process.cwd(), 'library'), roots().libraryRoot);
    await organizeLibrary();
  })();
}
async function updateCatalog<T>(change: (value: Catalog) => T | Promise<T>): Promise<T> {
  const context = current();
  const task = context.indexLock.catch(() => {}).then(async () => {
    await prepareLibrary();
    await mkdir(roots().libraryRoot, { recursive: true });
    const value = await catalog();
    const result = await change(value);
    const temp = `${indexPath()}.${randomUUID()}.tmp`;
    try { await writeIndex(temp, toStored(value)); await rename(temp, indexPath()); }
    catch (error) { await unlink(temp).catch(() => {}); throw error; }
    return result;
  });
  context.indexLock = task;
  return task;
}
/** After a restore the folders differ from the catalog: forget the old entries so listDecks finds the restored files. */
export async function resetCatalogForRestore(): Promise<void> {
  const { presentationsRoot, featureToursRoot } = roots();
  const inLibrary = (path: string) => [presentationsRoot, featureToursRoot].some(root => path.startsWith(root + sep));
  await updateCatalog(value => {
    value.entries = Object.fromEntries(Object.entries(value.entries).filter(([, path]) => !inLibrary(path)));
    value.hidden = value.hidden.filter(id => Object.hasOwn(value.entries, id));
  });
}
async function writeIndex(path: string, content: string): Promise<void> {
  const file = await open(path, 'wx');
  try { await file.writeFile(content); await file.sync(); }
  finally { await file.close(); }
}
function validName(name: string): boolean {
  return typeof name === 'string' && /^[\w][\w .-]*\.(md|mdx)$/i.test(name);
}

export function deckId(name: string): string {
  return Buffer.from(name, 'utf8').toString('base64url');
}

function decode(id: string): string {
  if (!/^[A-Za-z0-9_-]+$/.test(id)) throw new LibraryError(400, 'Invalid deck id');
  const name = Buffer.from(id, 'base64url').toString('utf8');
  if (deckId(name) !== id || !name || isAbsolute(name) || name.split(/[\\/]/).some(p => p === '..' || p === '.' || !p)) throw new LibraryError(400, 'Invalid deck id');
  return name;
}

export class LibraryError extends Error {
  constructor(public status: number, message: string, public details?: unknown) { super(message); }
}

async function pathFor(id: string, mustExist = true): Promise<string> {
  await prepareLibrary();
  if (mustExist) {
    const value = await catalog();
    const path = value.entries[id];
    if (!path || value.hidden.includes(id)) throw new LibraryError(404, 'File is not in the library');
    if (!isAbsolute(path) || !extensions.has(path.slice(path.lastIndexOf('.')).toLowerCase())) throw new LibraryError(500, 'Invalid library path');
    if (await hasSymlink(path)) throw new LibraryError(403, 'Granted file moved or became a symlink; relink it');
    return path;
  }
  const name = decode(id);
  const tourPrefix = `feature-tours${sep}`;
  const tour = name.startsWith(tourPrefix);
  const filename = tour ? name.slice(tourPrefix.length) : name;
  if (!validName(filename)) throw new LibraryError(400, 'Invalid deck name');
  const root = tour ? roots().featureToursRoot : roots().presentationsRoot;
  await mkdir(root, { recursive: true });
  if (await hasSymlink(root)) throw new LibraryError(403, 'Presentation storage must not be a symlink');
  return join(root, filename);
}

async function read(id: string) {
  const path = await pathFor(id);
  const info = await stat(path);
  if (!info.isFile() || info.size > 2_000_000) throw new LibraryError(400, 'Deck must be a file under 2 MB');
  const bytes = await readFile(path);
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  const revision = createHash('sha256').update(bytes).update(`:${info.dev}:${info.ino}:${info.mtimeMs}`).digest('hex');
  return { text, revision, path, info };
}

export async function filenameTitle(id: string): Promise<string> {
  return basename(await pathFor(id)).replace(/\.(md|mdx)$/i, '');
}

export async function deckDirectory(id: string): Promise<string> {
  return dirname(await pathFor(id));
}

export async function openDeck(id: string) {
  const { text, revision } = await read(id);
  return { id, text, revision, ...compileDeck(text, await filenameTitle(id)) };
}

export async function readDeckBaseline(
  id: string,
  target: 'disk' | 'head',
): Promise<{ target: 'disk' | 'head'; available: boolean; reason?: string; text: string }> {
  if (target === 'disk') {
    const { text } = await read(id);
    return { target: 'disk', available: true, text };
  }
  const filePath = await pathFor(id);
  if (current().protected) {
    return { target: 'head', available: false, reason: 'Protected profiles have no git history.', text: '' };
  }
  try {
    const { stdout: rawTop } = await execFileAsync(
      'git',
      ['-C', dirname(filePath), 'rev-parse', '--show-toplevel'],
      { timeout: 4000, maxBuffer: 256_000, windowsHide: true },
    );
    const repoRoot = resolve(rawTop.trim());
    const relPosix = relative(repoRoot, resolve(filePath)).split(sep).join('/');
    if (!relPosix || relPosix.startsWith('..') || isAbsolute(relPosix)) {
      return { target: 'head', available: false, reason: 'Deck lies outside the git repository root.', text: '' };
    }
    const { stdout } = await execFileAsync(
      'git',
      ['-C', repoRoot, 'show', `HEAD:${relPosix}`],
      { timeout: 4000, maxBuffer: 2_500_000, windowsHide: true },
    );
    return { target: 'head', available: true, text: stdout };
  } catch {
    return { target: 'head', available: false, reason: 'Deck has no committed version in git HEAD.', text: '' };
  }
}

export interface PersistedMark {
  readonly slideId: string;
  readonly step: number;
  readonly tool: 'pen' | 'highlight';
  readonly color: string;
  readonly width: number;
  readonly points: ReadonlyArray<{ readonly x: number; readonly y: number }>;
}

function isValidPersistedMark(raw: unknown): raw is PersistedMark {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const mark = raw as Record<string, unknown>;
  return typeof mark.slideId === 'string' && /^[A-Za-z][\w-]*$/.test(mark.slideId) &&
    typeof mark.step === 'number' && Number.isInteger(mark.step) && mark.step >= 0 && mark.step <= 500 &&
    (mark.tool === 'pen' || mark.tool === 'highlight') &&
    typeof mark.color === 'string' && /^#[\da-fA-F]{6}$/.test(mark.color) &&
    typeof mark.width === 'number' && Number.isFinite(mark.width) && mark.width >= 1 && mark.width <= 30 &&
    Array.isArray(mark.points) && mark.points.length >= 2 && mark.points.length <= 2000 &&
    mark.points.every(pt =>
      Boolean(pt) && typeof pt === 'object' &&
      typeof (pt as { x?: unknown }).x === 'number' && Number.isFinite((pt as { x: number }).x) &&
      (pt as { x: number }).x >= 0 && (pt as { x: number }).x <= 1 &&
      typeof (pt as { y?: unknown }).y === 'number' && Number.isFinite((pt as { y: number }).y) &&
      (pt as { y: number }).y >= 0 && (pt as { y: number }).y <= 1,
    );
}

async function sidecarPathFor(id: string): Promise<string> {
  const deckPath = await pathFor(id);
  const sidecar = `${deckPath}.annotations.json`;
  try {
    await lstat(sidecar);
    if (await hasSymlink(sidecar)) {
      throw new LibraryError(403, 'Annotations sidecar must not be a symlink');
    }
  } catch (error) {
    if (!(error instanceof Error) || !('code' in error) || error.code !== 'ENOENT') throw error;
  }
  return sidecar;
}

export async function hasDeckAnnotations(id: string): Promise<boolean> {
  try {
    const sidecar = await sidecarPathFor(id);
    const info = await stat(sidecar);
    return info.isFile() && info.size > 0 && info.size <= 2_000_000;
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return false;
    throw error;
  }
}

export async function loadDeckAnnotations(id: string): Promise<PersistedMark[]> {
  const sidecar = await sidecarPathFor(id);
  let content: string;
  try {
    const info = await stat(sidecar);
    if (!info.isFile() || info.size > 2_000_000) throw new LibraryError(400, 'Annotations sidecar exceeds 2 MB');
    content = await readFile(sidecar, 'utf8');
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return [];
    throw error;
  }
  let parsed: unknown;
  try { parsed = JSON.parse(content); }
  catch { throw new LibraryError(422, 'Annotations sidecar is malformed JSON'); }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new LibraryError(422, 'Invalid annotations sidecar structure');
  }
  const obj = parsed as Record<string, unknown>;
  if (obj.formatVersion !== 1 || !Array.isArray(obj.marks) || obj.marks.length > 500 || !obj.marks.every(isValidPersistedMark)) {
    throw new LibraryError(422, 'Invalid annotations sidecar marks');
  }
  return obj.marks;
}

export async function saveDeckAnnotations(id: string, marks: readonly PersistedMark[]): Promise<void> {
  if (marks.length > 500 || !marks.every(isValidPersistedMark)) {
    throw new LibraryError(400, 'Invalid annotations payload');
  }
  const sidecar = await sidecarPathFor(id);
  if (marks.length === 0) {
    await unlink(sidecar).catch(err => {
      if (!(err instanceof Error) || !('code' in err) || err.code !== 'ENOENT') throw err;
    });
    return;
  }
  const payload = JSON.stringify({ formatVersion: 1, marks }, null, 2);
  const temp = `${sidecar}.${randomUUID()}.tmp`;
  try {
    await writeIndex(temp, payload);
    await rename(temp, sidecar);
  } catch (error) {
    await unlink(temp).catch(() => {});
    throw error;
  }
}

export async function deleteDeckAnnotations(id: string): Promise<void> {
  const sidecar = await sidecarPathFor(id);
  await unlink(sidecar).catch(err => {
    if (!(err instanceof Error) || !('code' in err) || err.code !== 'ENOENT') throw err;
  });
}

export async function listTemplates(customDir = roots().templatesRoot): Promise<DeckTemplateOption[]> {
  const custom: DeckTemplateOption[] = [];
  try {
    await mkdir(customDir, { recursive: true });
    if (!(await hasSymlink(customDir))) {
      for (const entry of await readdir(customDir, { withFileTypes: true })) {
        if (!entry.isFile()) continue;
        const ext = entry.name.slice(entry.name.lastIndexOf('.')).toLowerCase();
        if (!extensions.has(ext)) continue;
        const fullPath = join(customDir, entry.name);
        if (await hasSymlink(fullPath)) continue;
        const info = await stat(fullPath);
        if (!info.isFile() || info.size > 2_000_000) continue;
        const baseLabel = entry.name.replace(/\.(md|mdx)$/i, '');
        custom.push({ id: `custom:${entry.name}`, label: `${baseLabel} (custom)`, kind: 'custom' });
      }
    }
  } catch { /* ignore unavailable custom templates folder */ }
  custom.sort((a, b) => a.label.localeCompare(b.label));
  return [...builtInTemplates, ...custom];
}

export async function resolveStarterContent(
  templateId: string | undefined,
  title: string,
  customDir = roots().templatesRoot,
): Promise<string> {
  if (!templateId || templateId === 'blank') {
    return renderStarterTemplate('blank', title);
  }
  if (isBuiltInTemplateId(templateId)) {
    return renderStarterTemplate(templateId, title);
  }
  if (!templateId.startsWith('custom:')) {
    throw new LibraryError(400, `Unknown template: ${templateId}`);
  }
  const filename = templateId.slice('custom:'.length);
  if (!filename || filename.includes('/') || filename.includes('\\') || filename.includes('..') ||
      !extensions.has(filename.slice(filename.lastIndexOf('.')).toLowerCase())) {
    throw new LibraryError(400, 'Invalid custom template name');
  }
  const fullPath = resolve(customDir, filename);
  if (!within(resolve(customDir), fullPath)) throw new LibraryError(403, 'Template path outside templates directory');
  let fileStat;
  try { fileStat = await stat(fullPath); }
  catch { throw new LibraryError(404, `Template not found: ${filename}`); }
  if (!fileStat.isFile() || await hasSymlink(fullPath)) throw new LibraryError(403, 'Template must be a regular file');
  if (fileStat.size > 2_000_000) throw new LibraryError(400, 'Template exceeds 2 MB');
  const raw = await readFile(fullPath, 'utf8');
  let titled: string;
  try { titled = setDeckTitle(raw, title); }
  catch { titled = `---\nslides:\n  formatVersion: 1\n  title: ${JSON.stringify(title)}\n---\n\n${raw}`; }
  const compiled = compileDeck(titled, title);
  if (!compiled.deck) throw new LibraryError(422, 'Custom template has syntax diagnostics', compiled.diagnostics);
  return titled;
}

export async function listDecks() {
  const { presentationsRoot, featureToursRoot } = roots();
  await prepareLibrary();
  await mkdir(presentationsRoot, { recursive: true });
  await mkdir(featureToursRoot, { recursive: true });
  const found: Record<string, string> = {};
  async function walk(dir: string, root: string, tour: boolean, depth: number) {
    if (depth > 8 || Object.keys(found).length >= 1000) return;
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) await walk(path, root, tour, depth + 1);
      else if (entry.isFile() && extensions.has(entry.name.slice(entry.name.lastIndexOf('.')).toLowerCase())) {
        const name = relative(root, path);
        found[tour ? featureTourDeckId(name) : deckId(name)] = path;
      }
    }
  }
  await walk(presentationsRoot, presentationsRoot, false, 0);
  await walk(featureToursRoot, featureToursRoot, true, 0);
  return updateCatalog(async value => {
    const registered = new Set(Object.values(value.entries));
    for (const [id, path] of Object.entries(found)) {
      if (registered.has(path)) continue;
      if (value.entries[id] && value.entries[id] !== path) throw new LibraryError(409, `Library entry conflict: ${id}`);
      value.entries[id] = path;
      registered.add(path);
    }
    const decks: {
      id: string; name: string; title: string; deckTitle?: string; path: string; missing: boolean;
      kind: 'tour' | 'presentation'; updatedAt?: number; docMeta?: DocumentMeta; cover?: DeckCoverPreview;
    }[] = [];
    for (const [id, path] of Object.entries(value.entries)) {
      if (value.hidden.includes(id)) continue;
      let missing = false;
      let size = 0;
      let updatedAt = 0;
      try {
        const file = await stat(path);
        missing = !file.isFile();
        size = file.size;
        updatedAt = Math.floor(file.mtimeMs);
      } catch (error) {
        if (error instanceof Error && 'code' in error && ['ENOENT', 'ENOTDIR'].includes(String(error.code))) missing = true;
        else throw error;
      }
      const name = basename(path);
      const fallbackTitle = name.replace(/\.(md|mdx)$/i, '');
      let docMeta: DocumentMeta | undefined;
      let deckTitle: string | undefined;
      let cover: DeckCoverPreview | undefined;
      if (!missing && size <= 2_000_000) {
        try {
          const text = await readFile(path, 'utf8');
          const compiled = compileDeck(text, fallbackTitle).deck;
          if (compiled) {
            docMeta = compiled.docMeta;
            deckTitle = compiled.title;
            const playable = playableDeck(compiled);
            if (playable.slides.length > 0) {
              const renderedCover = renderDeck({ ...playable, slides: [playable.slides[0]] });
              cover = {
                title: renderedCover.title,
                theme: renderedCover.theme,
                master: renderedCover.master,
                slide: renderedCover.slides[0],
              };
            }
          }
        } catch { /* unreadable or broken deck still lists safely */ }
      }
      decks.push({
        id, name, title: fallbackTitle, ...(deckTitle ? { deckTitle } : {}), path, missing,
        kind: within(featureToursRoot, path) ? 'tour' : 'presentation',
        ...(updatedAt ? { updatedAt } : {}),
        ...(docMeta ? { docMeta } : {}),
        ...(cover ? { cover } : {}),
      });
    }
    return decks.sort((a, b) => a.name.localeCompare(b.name));
  });
}

export async function grantDeck(path: string, relinkId?: string) {
  if (current().protected) throw new LibraryError(403, 'Protected profiles cannot open files from the disk; create or duplicate a deck instead');
  const { presentationsRoot, featureToursRoot } = roots();
  if (typeof path !== 'string' || !isAbsolute(path) || !extensions.has(path.slice(path.lastIndexOf('.')).toLowerCase())) {
    throw new LibraryError(400, 'Enter an absolute .md or .mdx file path');
  }
  const resolved = resolve(path);
  if (await hasSymlink(resolved) || !(await stat(resolved)).isFile()) throw new LibraryError(403, 'Select a regular file, not a symlink');
  if ((await stat(resolved)).size > 2_000_000) throw new LibraryError(400, 'Deck exceeds 2 MB');
  await prepareLibrary();
  const canonical = await realpath(resolved);
  const canonicalTours = await realpath(featureToursRoot).catch(() => featureToursRoot);
  const canonicalPresentations = await realpath(presentationsRoot).catch(() => presentationsRoot);
  const inTours = within(canonicalTours, canonical);
  const inPresentations = !inTours && within(canonicalPresentations, canonical);
  const id = relinkId || (inTours ? featureTourDeckId(relative(canonicalTours, canonical))
    : inPresentations ? deckId(relative(canonicalPresentations, canonical)) : `ext-${randomUUID()}`);
  const storedPath = inTours ? join(featureToursRoot, relative(canonicalTours, canonical))
    : inPresentations ? join(presentationsRoot, relative(canonicalPresentations, canonical)) : resolved;
  await updateCatalog(async value => {
    if (relinkId && !Object.hasOwn(value.entries, relinkId)) throw new LibraryError(404, 'Library entry not found');
    for (const [other, item] of Object.entries(value.entries)) {
      if (other === id || value.hidden.includes(other)) continue;
      if (item === storedPath || (await realpath(item).catch(() => item)) === canonical) {
        throw new LibraryError(409, 'File is already in the library');
      }
    }
    value.entries[id] = storedPath;
    value.hidden = value.hidden.filter(item => item !== id);
  });
  return { id };
}

export async function removeDeck(id: string) {
  await updateCatalog(value => {
    if (!Object.hasOwn(value.entries, id) || value.hidden.includes(id)) throw new LibraryError(404, 'Library entry not found');
    value.hidden.push(id);
  });
}

export async function createDeck(name: string, text: string, kind: 'presentation' | 'tour' = 'presentation') {
  if (!validName(name) || typeof text !== 'string') throw new LibraryError(400, 'Invalid deck name or source');
  const compiled = compileDeck(text);
  if (!compiled.deck) throw new LibraryError(422, 'Invalid source', compiled.diagnostics);
  await prepareLibrary();
  const id = kind === 'tour' ? featureTourDeckId(name) : deckId(name);
  const path = await pathFor(id, false);
  const handle = await open(path, 'wx');
  try { await handle.writeFile(text); await handle.sync(); }
  finally { await handle.close(); }
  await updateCatalog(value => { value.entries[id] = path; value.hidden = value.hidden.filter(item => item !== id); });
  return openDeck(id);
}

export async function duplicateDeck(id: string, name: string) {
  if (!validName(name)) throw new LibraryError(400, 'Invalid deck name');
  const source = await read(id);
  const destination = await pathFor(deckId(name), false);
  await copyFile(source.path, destination, constants.COPYFILE_EXCL);
  await updateCatalog(value => { value.entries[deckId(name)] = destination; value.hidden = value.hidden.filter(item => item !== deckId(name)); });
  return openDeck(deckId(name));
}

export async function renameDeck(id: string, name: string, baseRevision: string) {
  if (!validName(name) || typeof baseRevision !== 'string') throw new LibraryError(400, 'Invalid rename request');
  const source = await read(id);
  if (source.revision !== baseRevision) throw new LibraryError(409, 'Deck changed on disk', {
    diskRevision: source.revision, diskText: source.text
  });
  const nextId = within(roots().featureToursRoot, source.path) ? featureTourDeckId(name) : deckId(name);
  const destination = await pathFor(nextId, false);
  if (destination.toLowerCase() === source.path.toLowerCase()) return openDeck(id);
  await link(source.path, destination);
  try { await unlink(source.path); }
  catch (error) {
    await unlink(destination).catch(cleanupError => console.error('Cannot clean up failed rename:', cleanupError));
    throw error;
  }
  await updateCatalog(value => {
    delete value.entries[id];
    value.entries[nextId] = destination;
  });
  return openDeck(nextId);
}

export async function deleteDeck(id: string, baseRevision: string, confirm: boolean) {
  if (!confirm || typeof baseRevision !== 'string') throw new LibraryError(400, 'Confirmed revision required for delete');
  const disk = await read(id);
  if (disk.revision !== baseRevision) throw new LibraryError(409, 'Deck changed on disk', {
    diskRevision: disk.revision, diskText: disk.text
  });
  await unlink(disk.path);
  await updateCatalog(value => { delete value.entries[id]; });
  return { deleted: true };
}

export async function saveDeck(id: string, baseRevision: string, text: string) {
  if (typeof baseRevision !== 'string' || typeof text !== 'string' || text.length > 2_000_000) throw new LibraryError(400, 'Invalid save request');
  const { locks } = current();
  const predecessor = locks.get(id) ?? Promise.resolve();
  const task = predecessor.catch(() => {}).then(async () => {
    const disk = await read(id);
    if (disk.revision !== baseRevision) throw new LibraryError(409, 'Deck changed on disk', {
      diskRevision: disk.revision, diskText: disk.text, draftText: text
    });
    const path = await pathFor(id);
    if (path !== disk.path) throw new LibraryError(409, 'Deck path changed during save', {
      diskRevision: disk.revision, diskText: disk.text, draftText: text
    });
    const temp = join(dirname(path), `.${basename(path)}.${crypto.randomUUID()}.tmp`);
    const handle = await open(temp, 'wx', disk.info.mode);
    try {
      await handle.writeFile(text);
      await handle.sync();
    } finally { await handle.close(); }
    try {
      const latest = await read(id);
      if (latest.revision !== disk.revision || latest.path !== disk.path) throw new LibraryError(409, 'Deck changed on disk', {
        diskRevision: latest.revision, diskText: latest.text, draftText: text
      });
      await rename(temp, path);
      try {
        const parent = await open(dirname(path), 'r');
        try { await parent.sync(); } finally { await parent.close(); }
      } catch (error) {
        if (process.platform !== 'win32') throw error;
      }
    } catch (error) {
      await unlink(temp).catch(() => {});
      throw error;
    }
    const persisted = await read(id);
    if (persisted.text !== text) throw new LibraryError(500, 'Saved bytes differ from requested source');
    return { revision: persisted.revision, ...compileDeck(text, await filenameTitle(id)) };
  });
  locks.set(id, task);
  try { return await task; }
  finally { if (locks.get(id) === task) locks.delete(id); }
}
