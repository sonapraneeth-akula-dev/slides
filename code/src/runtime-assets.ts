import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { registerEmbeddedCatalogs, type CatalogName } from './runtime-data';

export interface EmbeddedBundle {
  catalogData: Partial<Record<CatalogName, unknown>>;
  distFiles: Record<string, { base64: string; mime: string }>;
  audienceAssets: string[];
  featureTourMdx: string;
  leakmonShowcaseMdx?: string;
  sampleLandscapeSvgBase64: string;
  exportCss: string;
  exportPlayerJs: string;
}

let embeddedBundle: EmbeddedBundle | null = null;

export function registerEmbeddedBundle(bundle: EmbeddedBundle): void {
  embeddedBundle = bundle;
  registerEmbeddedCatalogs(bundle.catalogData);
}

export function getEmbeddedBundle(): EmbeddedBundle | null {
  return embeddedBundle;
}

export interface PublicDistAsset {
  body: BodyInit;
  type: string;
  encoding?: 'br' | 'gzip';
  etag: string;
  immutable: boolean;
}

export async function readPublicDistAsset(
  asset: string,
  acceptEncoding = '',
): Promise<PublicDistAsset | null> {
  const immutable = asset.startsWith('_astro/');
  const diskPath = join(process.cwd(), 'dist', asset);
  const diskFile = Bun.file(diskPath);
  if (await diskFile.exists()) {
    const rawBuf = Buffer.from(await diskFile.arrayBuffer());
    const etag = `"${createHash('sha256').update(rawBuf).digest('base64url').slice(0, 16)}"`;
    if (/\bbr\b/.test(acceptEncoding)) {
      const brFile = Bun.file(`${diskPath}.br`);
      if (await brFile.exists()) {
        return { body: brFile, type: diskFile.type, encoding: 'br', etag, immutable };
      }
    }
    if (/\bgzip\b/.test(acceptEncoding)) {
      const gzFile = Bun.file(`${diskPath}.gz`);
      if (await gzFile.exists()) {
        return { body: gzFile, type: diskFile.type, encoding: 'gzip', etag, immutable };
      }
    }
    return { body: new Uint8Array(rawBuf), type: diskFile.type, etag, immutable };
  }
  const embedded = embeddedBundle?.distFiles[asset];
  if (!embedded) return null;
  const raw = Buffer.from(embedded.base64, 'base64');
  const etag = `"${createHash('sha256').update(raw).digest('base64url').slice(0, 16)}"`;
  return { body: new Uint8Array(raw), type: embedded.mime, etag, immutable };
}

export async function hasUiAssets(): Promise<boolean> {
  if (await Bun.file(join(process.cwd(), 'dist', 'index.html')).exists()) return true;
  return Boolean(embeddedBundle?.distFiles['index.html']);
}

export async function readFeatureTourBundle(): Promise<string | null> {
  for (const candidate of [join(process.cwd(), 'public', 'feature-tour.mdx'), join(process.cwd(), 'dist', 'feature-tour.mdx')]) {
    const file = Bun.file(candidate);
    if (await file.exists()) return file.text();
  }
  return embeddedBundle?.featureTourMdx ?? null;
}

export async function readLeakMonShowcaseBundle(): Promise<string | null> {
  for (const candidate of [join(process.cwd(), 'public', 'leakmon-showcase.mdx'), join(process.cwd(), 'dist', 'leakmon-showcase.mdx')]) {
    const file = Bun.file(candidate);
    if (await file.exists()) return file.text();
  }
  return embeddedBundle?.leakmonShowcaseMdx ?? null;
}

export async function readBundledSampleSvg(): Promise<Buffer | null> {
  for (const dir of ['public', 'dist']) {
    const path = join(process.cwd(), dir, 'sample-landscape.svg');
    try { return await readFile(path); }
    catch (error) {
      if (!(error instanceof Error) || !('code' in error) || error.code !== 'ENOENT') throw error;
    }
  }
  return embeddedBundle ? Buffer.from(embeddedBundle.sampleLandscapeSvgBase64, 'base64') : null;
}

export function createAudienceAssetLookup(): (() => Set<string>) | null {
  const manifest = join(process.cwd(), 'build', 'audience-assets.json');
  if (existsSync(manifest)) {
    let cache = { mtime: -1, allowed: new Set<string>() };
    const lookup = () => {
      try {
        const mtime = statSync(manifest).mtimeMs;
        if (mtime !== cache.mtime) cache = { mtime, allowed: new Set(JSON.parse(readFileSync(manifest, 'utf8'))) };
      } catch { /* retain previous manifest during concurrent rebuild */ }
      return cache.allowed;
    };
    lookup();
    return lookup;
  }
  if (embeddedBundle) {
    const fixed = new Set(embeddedBundle.audienceAssets);
    return () => fixed;
  }
  return null;
}
