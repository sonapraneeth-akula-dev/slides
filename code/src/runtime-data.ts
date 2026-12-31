import type bundledHandoutLayouts from './data/handout-layouts.json';
import type bundledMasterSamples from './data/master-samples.json';
import type bundledSlideOptions from './data/slide-options.json';
import type bundledTemplates from './data/templates.json';

export interface CatalogMap {
  readonly templates: typeof bundledTemplates;
  readonly 'slide-options': typeof bundledSlideOptions;
  readonly 'handout-layouts': typeof bundledHandoutLayouts;
  readonly 'master-samples': typeof bundledMasterSamples;
}
export type CatalogName = keyof CatalogMap;
export const catalogNames: readonly CatalogName[] = ['templates', 'slide-options', 'handout-layouts', 'master-samples'];

/** Public URL the host serves the live catalogs from. */
export const catalogUrl = '/data/slides-catalog.json';

// Browser bundles carry no catalog bytes: the host-served snapshot (browser) or the embedded copy (standalone binary) fills these in.
let embedded: Partial<CatalogMap> = {};

/** Server side: standalone binaries register their embedded catalogs as the on-disk fallback. */
export function registerEmbeddedCatalogs(catalogs: Partial<Record<CatalogName, unknown>>): void {
  embedded = catalogs as Partial<CatalogMap>;
}

// Exported decks carry only the catalogs they render with; the rest are never read at runtime.
const emptyCatalogs: Partial<CatalogMap> = { templates: {} as CatalogMap['templates'], 'master-samples': [] as unknown as CatalogMap['master-samples'] };
const arrayCatalogs: ReadonlySet<CatalogName> = new Set<CatalogName>(['master-samples']);
interface NodeModules {
  readonly fs: typeof import('node:fs');
  readonly path: typeof import('node:path');
  readonly env: Record<string, string | undefined>;
  cwd(): string;
}

function loadNode(): NodeModules | null {
  const proc = globalThis.process;
  const fs = proc?.getBuiltinModule?.('node:fs');
  const path = proc?.getBuiltinModule?.('node:path');
  if (!proc || !fs || !path) return null;
  return { fs, path, env: proc.env, cwd: () => proc.cwd() };
}
const node = loadNode();

let browserCatalogs: Partial<CatalogMap> = {};

/** Browser side: replaces the embedded fallback with catalogs fetched from the host. */
export function applyCatalogs(snapshot: Partial<Record<CatalogName, unknown>>): void {
  const next: Partial<Record<CatalogName, unknown>> = {};
  for (const name of catalogNames) {
    const value = snapshot[name];
    if (typeof value === 'object' && value !== null && Array.isArray(value) === arrayCatalogs.has(name)) next[name] = value;
  }
  browserCatalogs = next as Partial<CatalogMap>;
}

let dirKey = '';
let dirValue: string | null = null;

/** SLIDES_DATA_DIR, then <cwd>/src/data, then <cwd>/code/src/data; null when none exists on disk. */
export function resolveDataDir(): string | null {
  if (!node) return null;
  const cwd = node.cwd();
  const key = `${node.env.SLIDES_DATA_DIR ?? ''}\0${cwd}`;
  if (key === dirKey) return dirValue;
  const { fs, path } = node;
  const candidates = [
    node.env.SLIDES_DATA_DIR ? path.resolve(node.env.SLIDES_DATA_DIR) : '',
    path.resolve(cwd, 'src', 'data'),
    path.resolve(cwd, 'code', 'src', 'data'),
  ];
  dirKey = key;
  dirValue = candidates.find((dir) => dir && fs.existsSync(dir)) ?? null;
  return dirValue;
}

interface DiskEntry { readonly stamp: string; readonly value: object }
const diskCache = new Map<string, DiskEntry>();

function statStamp(file: string): string | null {
  try {
    const { mtimeMs, size } = node!.fs.statSync(file);
    return `${mtimeMs}:${size}`;
  } catch {
    return null;
  }
}

function readDisk(name: CatalogName): object | undefined {
  const dir = resolveDataDir();
  if (!dir || !node) return undefined;
  const file = node.path.join(dir, `${name}.json`);
  const stamp = statStamp(file);
  if (stamp === null) return undefined;
  const cached = diskCache.get(file);
  if (cached?.stamp === stamp) return cached.value;
  try {
    const value: unknown = JSON.parse(node.fs.readFileSync(file, 'utf8'));
    if (typeof value !== 'object' || value === null || Array.isArray(value) !== arrayCatalogs.has(name)) {
      throw new Error('Unexpected catalog shape');
    }
    diskCache.set(file, { stamp, value });
    return value;
  } catch {
    // A half-written or invalid edit keeps the last good catalog until the file is fixed.
    return cached?.value;
  }
}

/** Current catalog: disk (mtime-cached) on server/CLI, host-fetched snapshot in the browser, else embedded. */
export function getCatalog<K extends CatalogName>(name: K): CatalogMap[K] {
  const value = readDisk(name) ?? browserCatalogs[name] ?? embedded[name] ?? emptyCatalogs[name];
  if (!value) throw new Error(`Catalog '${name}' is not loaded`);
  return value as CatalogMap[K];
}

export function catalogSnapshot(): CatalogMap {
  return Object.fromEntries(catalogNames.map((name) => [name, getCatalog(name)])) as unknown as CatalogMap;
}

/** Changes whenever any catalog file on disk changes; used as the HTTP ETag. */
export function catalogStamp(): string {
  const dir = resolveDataDir();
  if (!dir || !node) return 'embedded';
  const { path } = node;
  return catalogNames.map((name) => statStamp(path.join(dir, `${name}.json`)) ?? 'embedded').join('|');
}

/** Memoizes `build` until the source catalog object changes. */
export function derived<S extends object, R>(source: () => S, build: (value: S) => R): () => R {
  let last: S | undefined;
  let out: R;
  return () => {
    const value = source();
    if (value !== last) {
      out = build(value);
      last = value;
    }
    return out;
  };
}

/** Array/object view that always reflects the current `read()` result. */
export function live<T extends object>(read: () => T): T {
  const bind = (target: T, value: unknown) => (typeof value === 'function' ? value.bind(target) : value);
  return new Proxy((Array.isArray(read()) ? [] : {}) as T, {
    get: (_, key) => bind(read(), Reflect.get(read(), key)),
    has: (_, key) => Reflect.has(read(), key),
    ownKeys: () => Reflect.ownKeys(read()),
    getOwnPropertyDescriptor: (_, key) => Reflect.getOwnPropertyDescriptor(read(), key),
    getPrototypeOf: () => Reflect.getPrototypeOf(read()),
  });
}
