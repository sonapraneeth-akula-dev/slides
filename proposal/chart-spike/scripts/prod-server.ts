import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';

const COMPRESSIBLE = new Set([
  '.html', '.js', '.mjs', '.css', '.svg', '.json', '.webmanifest', '.txt', '.xml', '.wasm',
]);

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.wasm': 'application/wasm',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
};

const distDir = path.resolve(process.env.DIST_DIR ?? 'dist');

function walkFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

if (process.argv.includes('--precompress')) {
  let count = 0, rawSum = 0, gzSum = 0, brSum = 0;
  for (const file of walkFiles(distDir)) {
    const ext = path.extname(file).toLowerCase();
    if (!COMPRESSIBLE.has(ext)) continue;
    const raw = readFileSync(file);
    rawSum += raw.byteLength;
    count++;
    const br = brotliCompressSync(raw, {
      params: {
        [constants.BROTLI_PARAM_QUALITY]: 11,
        [constants.BROTLI_PARAM_SIZE_HINT]: raw.byteLength,
      },
    });
    const gz = gzipSync(raw, { level: 9 });
    if (br.byteLength < raw.byteLength) {
      writeFileSync(`${file}.br`, br);
      brSum += br.byteLength;
    } else brSum += raw.byteLength;
    if (gz.byteLength < raw.byteLength) {
      writeFileSync(`${file}.gz`, gz);
      gzSum += gz.byteLength;
    } else gzSum += raw.byteLength;
  }
  const kb = (n: number) => `${(n / 1024).toFixed(2)} kB`;
  console.log(`Precompressed ${count} assets: raw ${kb(rawSum)} -> gzip ${kb(gzSum)} -> brotli ${kb(brSum)}`);
  process.exit(0);
}

interface Entry {
  raw: Buffer;
  br: Buffer | null;
  gz: Buffer | null;
  mime: string;
  etag: string;
  cacheControl: string;
}

if (!existsSync(distDir)) {
  console.error(`Missing build output at ${distDir}. Run 'bun run build:prod' first.`);
  process.exit(1);
}

const assets = new Map<string, Entry>();
for (const full of walkFiles(distDir)) {
  if (full.endsWith('.br') || full.endsWith('.gz')) continue;
  const rel = '/' + path.relative(distDir, full).replace(/\\/g, '/');
  const raw = readFileSync(full);
  const br = existsSync(`${full}.br`) ? readFileSync(`${full}.br`) : null;
  const gz = existsSync(`${full}.gz`) ? readFileSync(`${full}.gz`) : null;
  const base = path.posix.basename(rel);
  const isSw = base === 'sw.js' || base === 'registerSW.js' || /^workbox-[\w-]+\.js$/.test(base);
  const immutable = rel.startsWith('/assets/') || rel.startsWith('/_astro/');
  assets.set(rel, {
    raw,
    br,
    gz,
    mime: MIME[path.extname(full).toLowerCase()] ?? 'application/octet-stream',
    etag: `"${createHash('sha256').update(raw).digest('base64url').slice(0, 16)}"`,
    cacheControl: isSw
      ? 'no-cache, no-store, must-revalidate'
      : immutable
        ? 'public, max-age=31536000, immutable'
        : 'no-cache',
  });
}

const spaFallback = process.env.SPA_FALLBACK !== '0';
const host = process.env.HOST ?? '127.0.0.1';
const port = Number(process.env.PORT ?? 4173);

const server = Bun.serve({
  hostname: host,
  port,
  fetch(req) {
    const method = req.method;
    if (method !== 'GET' && method !== 'HEAD') {
      return new Response('Method Not Allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
    }
    let pathname: string;
    try {
      pathname = decodeURIComponent(new URL(req.url).pathname);
    } catch {
      return new Response('Bad Request', { status: 400 });
    }
    if (pathname.includes('\0') || pathname.includes('..') || pathname.includes('\\')) {
      return new Response('Forbidden', { status: 403 });
    }
    const clean = pathname === '/' ? '/index.html' : pathname.endsWith('/') ? pathname.slice(0, -1) : pathname;
    let entry = assets.get(clean);
    if (!entry && !path.posix.extname(clean)) {
      entry = assets.get(`${clean}/index.html`) ?? assets.get(`${clean}.html`);
      if (!entry && spaFallback) entry = assets.get('/index.html');
    }
    if (!entry) return new Response('Not Found', { status: 404 });

    const headers: Record<string, string> = {
      'Content-Type': entry.mime,
      ETag: entry.etag,
      'Cache-Control': entry.cacheControl,
      Vary: 'Accept-Encoding',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
    };
    if (req.headers.get('if-none-match') === entry.etag) {
      return new Response(null, { status: 304, headers });
    }
    const accept = req.headers.get('accept-encoding') ?? '';
    let body: Buffer = entry.raw;
    if (entry.br && /\bbr\b/.test(accept)) {
      body = entry.br;
      headers['Content-Encoding'] = 'br';
    } else if (entry.gz && /\bgzip\b/.test(accept)) {
      body = entry.gz;
      headers['Content-Encoding'] = 'gzip';
    }
    headers['Content-Length'] = String(body.byteLength);
    return new Response(method === 'HEAD' ? null : new Uint8Array(body), { status: 200, headers });
  },
});

console.log(`PROD static server listening on http://${host}:${server.port} (${assets.size} in-memory assets, Brotli/Gzip enabled)`);
