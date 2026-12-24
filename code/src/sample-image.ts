import { constants } from 'node:fs';
import { copyFile, mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { deckDirectory, hasSymlink, LibraryError, libraryRoot } from './library';
import { readBundledSampleSvg } from './runtime-assets';
import { parseAnyDeckAsset, sampleImageReference } from './sample-image-reference';
import { compileSandboxIslandDocument } from './sandbox-island';

async function bundledImage(): Promise<Buffer> {
  const bytes = await readBundledSampleSvg();
  if (!bytes) throw new LibraryError(500, 'Sample image is missing from the application');
  return bytes;
}

export async function ensureSampleImage(root = libraryRoot): Promise<Buffer> {
  const bytes = await bundledImage();
  const destination = join(root, sampleImageReference);
  await mkdir(join(root, 'assets'), { recursive: true });
  let sourcePath: string | null = null;
  for (const directory of ['public', 'dist']) {
    const candidate = join(process.cwd(), directory, 'sample-landscape.svg');
    try { await stat(candidate); sourcePath = candidate; break; } catch { /* fallback to embedded bytes */ }
  }
  try {
    if (sourcePath) await copyFile(sourcePath, destination, constants.COPYFILE_EXCL);
    else await writeFile(destination, bytes, { flag: 'wx' });
  } catch (error) {
    if (!(error instanceof Error) || !('code' in error) || error.code !== 'EEXIST') throw error;
  }
  const installed = await readFile(destination);
  if (!installed.equals(bytes)) throw new LibraryError(409, 'Sample image differs from the bundled asset; move it aside and restart the app');
  return installed;
}

export async function sampleImageResponse(method: 'GET' | 'HEAD'): Promise<Response> {
  const image = await ensureSampleImage();
  return assetResponse({ bytes: new Uint8Array(image), mime: 'image/svg+xml' }, method);
}

export function parseByteRange(
  rangeHeader: string | null | undefined,
  totalLength: number,
): { readonly start: number; readonly end: number } | 'unsatisfiable' | null {
  if (!rangeHeader || !rangeHeader.startsWith('bytes=')) return null;
  const spec = rangeHeader.slice('bytes='.length).trim();
  if (!spec || spec.includes(',')) return null;
  const match = /^(\d*)-(\d*)$/.exec(spec);
  if (!match || (match[1] === '' && match[2] === '')) return 'unsatisfiable';
  if (totalLength <= 0) return 'unsatisfiable';

  if (match[1] === '') {
    const suffixLength = Number(match[2]);
    if (!Number.isInteger(suffixLength) || suffixLength <= 0) return 'unsatisfiable';
    const start = Math.max(0, totalLength - suffixLength);
    return { start, end: totalLength - 1 };
  }

  const start = Number(match[1]);
  const end = match[2] === '' ? totalLength - 1 : Math.min(totalLength - 1, Number(match[2]));
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || start >= totalLength || end < start) {
    return 'unsatisfiable';
  }
  return { start, end };
}

export function assetResponse(
  asset: { bytes: Uint8Array<ArrayBuffer>; mime: string },
  method: 'GET' | 'HEAD',
  rangeHeader?: string | null,
): Response {
  const total = asset.bytes.byteLength;
  const baseHeaders: Record<string, string> = {
    'Content-Type': asset.mime,
    'Accept-Ranges': 'bytes',
    'Content-Security-Policy': "default-src 'none'; sandbox",
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
  };
  const parsedRange = parseByteRange(rangeHeader, total);
  if (parsedRange === 'unsatisfiable') {
    return new Response(null, {
      status: 416,
      headers: { ...baseHeaders, 'Content-Range': `bytes */${total}`, 'Content-Length': '0' },
    });
  }
  if (parsedRange) {
    const slice = asset.bytes.subarray(parsedRange.start, parsedRange.end + 1);
    return new Response(method === 'HEAD' ? null : slice, {
      status: 206,
      headers: {
        ...baseHeaders,
        'Content-Range': `bytes ${parsedRange.start}-${parsedRange.end}/${total}`,
        'Content-Length': String(slice.byteLength),
      },
    });
  }
  return new Response(method === 'HEAD' ? null : asset.bytes, {
    headers: { ...baseHeaders, 'Content-Length': String(total) },
  });
}

export async function readDeckAsset(deckId: string, relPath: string, root = libraryRoot): Promise<{ bytes: Uint8Array<ArrayBuffer>; mime: string } | null> {
  const parsed = parseAnyDeckAsset(`assets/${relPath}`);
  if (!parsed) return null;
  const { rel: normalized, mime } = parsed;
  const deckDir = await deckDirectory(deckId);
  const candidates = [join(deckDir, 'assets', ...normalized.split('/')), join(root, 'assets', ...normalized.split('/'))];
  const seen = new Set<string>();
  for (const candidate of candidates) {
    if (seen.has(candidate)) continue;
    seen.add(candidate);
    let info;
    try { info = await stat(candidate); }
    catch (error) {
      if (error instanceof Error && 'code' in error && ['ENOENT', 'ENOTDIR'].includes(String(error.code))) continue;
      throw error;
    }
    if (await hasSymlink(candidate)) throw new LibraryError(403, 'Deck asset must not be a symlink');
    const maxBytes = parsed.kind === 'island'
      ? 512_000
      : parsed.kind === 'data'
        ? 1_000_000
        : parsed.kind === 'audio'
          ? 25_000_000
          : parsed.kind === 'video'
            ? 50_000_000
            : 10_000_000;
    if (!info.isFile() || info.size > maxBytes) {
      throw new LibraryError(
        400,
        parsed.kind === 'island'
          ? 'Sandbox island source must be a file under 512 KB'
          : parsed.kind === 'data'
            ? 'Data asset must be a file under 1 MB'
            : parsed.kind === 'audio'
              ? 'Audio asset must be a file under 25 MB'
              : parsed.kind === 'video'
                ? 'Video asset must be a file under 50 MB'
                : 'Deck asset must be a file under 10 MB',
      );
    }
    const rawBuf = await readFile(candidate);
    if (parsed.kind === 'island') {
      try {
        const rawText = new TextDecoder('utf-8', { fatal: true }).decode(rawBuf);
        const compiledHtml = compileSandboxIslandDocument(normalized, rawText);
        return { bytes: new Uint8Array(Buffer.from(compiledHtml, 'utf8')), mime };
      } catch (err) {
        throw new LibraryError(422, err instanceof Error ? err.message : 'Failed to bundle sandbox island');
      }
    }
    return { bytes: new Uint8Array(rawBuf), mime };
  }
  return null;
}

export async function copyDeckAssetsForImport(
  sourceDeckId: string,
  targetDeckId: string,
  relPaths: readonly string[],
  root = libraryRoot,
): Promise<{ copied: string[]; assetMap: Record<string, string> }> {
  if (!relPaths.length || sourceDeckId === targetDeckId) {
    return { copied: [], assetMap: {} };
  }
  const [sourceDir, targetDir] = await Promise.all([
    deckDirectory(sourceDeckId),
    deckDirectory(targetDeckId),
  ]);
  if (sourceDir === targetDir) {
    return { copied: [], assetMap: {} };
  }
  const copied: string[] = [];
  const assetMap: Record<string, string> = {};
  for (const rawRel of relPaths) {
    const parsed = parseAnyDeckAsset(`assets/${rawRel}`);
    if (!parsed) continue;
    const { rel: normalized, kind } = parsed;
    const sourceCandidates = [
      join(sourceDir, 'assets', ...normalized.split('/')),
      join(root, 'assets', ...normalized.split('/')),
    ];
    let sourceBytes: Buffer | null = null;
    for (const candidate of sourceCandidates) {
      let info;
      try { info = await stat(candidate); }
      catch (error) {
        if (error instanceof Error && 'code' in error && ['ENOENT', 'ENOTDIR'].includes(String(error.code))) continue;
        throw error;
      }
      if (await hasSymlink(candidate)) throw new LibraryError(403, 'Source deck asset must not be a symlink');
      const maxBytes = kind === 'data' ? 1_000_000 : kind === 'audio' ? 25_000_000 : 50_000_000;
      if (!info.isFile() || info.size > maxBytes) {
        throw new LibraryError(400, 'Source deck asset exceeds size limit');
      }
      sourceBytes = await readFile(candidate);
      break;
    }
    if (!sourceBytes) continue;

    const destPrimary = join(targetDir, 'assets', ...normalized.split('/'));
    await mkdir(dirname(destPrimary), { recursive: true });
    if (await hasSymlink(dirname(destPrimary))) {
      throw new LibraryError(403, 'Destination assets directory must not be a symlink');
    }
    try {
      await writeFile(destPrimary, sourceBytes, { flag: 'wx' });
      copied.push(normalized);
      continue;
    } catch (error) {
      if (!(error instanceof Error) || !('code' in error) || error.code !== 'EEXIST') throw error;
    }
    if (await hasSymlink(destPrimary)) {
      throw new LibraryError(403, 'Destination deck asset must not be a symlink');
    }
    const existingBytes = await readFile(destPrimary);
    if (existingBytes.equals(sourceBytes)) continue;

    const dot = normalized.lastIndexOf('.');
    const stem = dot > 0 ? normalized.slice(0, dot) : normalized;
    const ext = dot > 0 ? normalized.slice(dot) : '';
    for (let suffix = 1; suffix <= 100; suffix++) {
      const candidateRel = suffix === 1 ? `${stem}-imported${ext}` : `${stem}-imported-${suffix}${ext}`;
      if (!parseAnyDeckAsset(`assets/${candidateRel}`)) break;
      const altDest = join(targetDir, 'assets', ...candidateRel.split('/'));
      try {
        await writeFile(altDest, sourceBytes, { flag: 'wx' });
        assetMap[normalized] = candidateRel;
        copied.push(candidateRel);
        break;
      } catch (error) {
        if (!(error instanceof Error) || !('code' in error) || error.code !== 'EEXIST') throw error;
      }
    }
  }
  return { copied, assetMap };
}
