import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';

const EXTS = new Set(['.html', '.js', '.mjs', '.css', '.svg', '.json', '.webmanifest', '.txt', '.xml', '.wasm']);

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const f = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(f));
    else if (e.isFile() && EXTS.has(path.extname(e.name).toLowerCase())) out.push(f);
  }
  return out;
}

const dist = path.resolve('dist');
let files = 0, rawBytes = 0, gzBytes = 0, brBytes = 0;
for (const file of walk(dist)) {
  const raw = readFileSync(file);
  rawBytes += raw.byteLength;
  files++;
  const br = brotliCompressSync(raw, {
    params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: raw.byteLength },
  });
  const gz = gzipSync(raw, { level: 9 });
  if (br.byteLength < raw.byteLength) { writeFileSync(`${file}.br`, br); brBytes += br.byteLength; } else brBytes += raw.byteLength;
  if (gz.byteLength < raw.byteLength) { writeFileSync(`${file}.gz`, gz); gzBytes += gz.byteLength; } else gzBytes += raw.byteLength;
}
const kb = (n: number) => `${(n / 1024).toFixed(2)} kB`;
console.log(`Precompressed ${files} assets: raw ${kb(rawBytes)} -> gzip ${kb(gzBytes)} -> brotli ${kb(brBytes)}`);
