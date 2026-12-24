export const sampleImageReference = 'assets/sample-landscape.svg';
export const sampleImageUrl = '/api/sample-image';

const imageMimeTypes: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
};

const fontMimeTypes: Record<string, string> = {
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
};

const dataMimeTypes: Record<string, string> = {
  '.csv': 'text/csv; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
};

const audioMimeTypes: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
};

const videoMimeTypes: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
};

function parseRelativeAssetPath(src: string): string | null {
  if (typeof src !== 'string' || !src.startsWith('assets/') || src.length > 240) return null;
  const rel = src.slice('assets/'.length);
  const parts = rel.split('/');
  if (!parts.length || parts.length > 3) return null;
  if (parts.some(part => !part || part === '.' || part === '..' || !/^[\w][\w.-]*$/.test(part))) return null;
  return rel;
}

export function parseAssetReference(src: string): string | null {
  const rel = parseRelativeAssetPath(src);
  return rel && assetMimeType(rel) ? rel : null;
}

export function parseFontAssetReference(src: string): string | null {
  const rel = parseRelativeAssetPath(src);
  return rel && fontMimeType(rel) ? rel : null;
}

export function parseDataAssetReference(src: string): string | null {
  const rel = parseRelativeAssetPath(src);
  return rel && dataAssetMimeType(rel) ? rel : null;
}

export function parseAudioAssetReference(src: string): string | null {
  const rel = parseRelativeAssetPath(src);
  return rel && audioAssetMimeType(rel) ? rel : null;
}

export function parseVideoAssetReference(src: string): string | null {
  const rel = parseRelativeAssetPath(src);
  return rel && videoAssetMimeType(rel) ? rel : null;
}

export function assetMimeType(relPath: string): string | null {
  const dot = relPath.lastIndexOf('.');
  if (dot <= 0) return null;
  return imageMimeTypes[relPath.slice(dot).toLowerCase()] ?? null;
}

export function fontMimeType(relPath: string): string | null {
  const dot = relPath.lastIndexOf('.');
  if (dot <= 0) return null;
  return fontMimeTypes[relPath.slice(dot).toLowerCase()] ?? null;
}

export function dataAssetMimeType(relPath: string): string | null {
  const dot = relPath.lastIndexOf('.');
  if (dot <= 0) return null;
  return dataMimeTypes[relPath.slice(dot).toLowerCase()] ?? null;
}

export function audioAssetMimeType(relPath: string): string | null {
  const dot = relPath.lastIndexOf('.');
  if (dot <= 0) return null;
  return audioMimeTypes[relPath.slice(dot).toLowerCase()] ?? null;
}

export function videoAssetMimeType(relPath: string): string | null {
  const dot = relPath.lastIndexOf('.');
  if (dot <= 0) return null;
  return videoMimeTypes[relPath.slice(dot).toLowerCase()] ?? null;
}

export function parseAnyDeckAsset(src: string): { readonly rel: string; readonly mime: string; readonly kind: 'image' | 'font' | 'data' | 'audio' | 'video' } | null {
  const rel = parseRelativeAssetPath(src);
  if (!rel) return null;
  const imgMime = assetMimeType(rel);
  if (imgMime) return { rel, mime: imgMime, kind: 'image' };
  const fntMime = fontMimeType(rel);
  if (fntMime) return { rel, mime: fntMime, kind: 'font' };
  const datMime = dataAssetMimeType(rel);
  if (datMime) return { rel, mime: datMime, kind: 'data' };
  const audMime = audioAssetMimeType(rel);
  if (audMime) return { rel, mime: audMime, kind: 'audio' };
  const vidMime = videoAssetMimeType(rel);
  if (vidMime) return { rel, mime: vidMime, kind: 'video' };
  return null;
}
