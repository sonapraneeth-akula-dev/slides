import { parseFontAssetReference } from './sample-image-reference';

export const defaultSansFontStack =
  '"Segoe UI Variable Display", "Segoe UI Variable Text", "Segoe UI", -apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "Ubuntu", "Cantarell", "Noto Sans", "Liberation Sans", system-ui, sans-serif';

export const defaultMonoFontStack =
  '"Cascadia Code PL", "Cascadia Code", "Cascadia Mono", "SF Mono", "JetBrains Mono", "Fira Code", "Ubuntu Mono", ui-monospace, "Consolas", "Menlo", "DejaVu Sans Mono", "Liberation Mono", monospace';

export const fontRoles = ['heading', 'body', 'code'] as const;
export type FontRole = typeof fontRoles[number];

export function validFontFamily(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 120 &&
    value.trim() === value && /^[\p{L}\p{M}\p{N} .,_'&()+-]+$/u.test(value);
}

export function derivedFontFamily(relPath: string): string {
  const base = relPath.split('/').pop() ?? relPath;
  const stem = base.replace(/\.(?:woff2|woff|ttf)$/i, '').replace(/[_-]+/g, ' ').trim();
  return validFontFamily(stem) ? stem : 'Slides Embedded Font';
}

export function fontFormatHint(relPath: string): 'woff2' | 'woff' | 'truetype' {
  const lower = relPath.toLowerCase();
  if (lower.endsWith('.woff2')) return 'woff2';
  if (lower.endsWith('.woff')) return 'woff';
  return 'truetype';
}

export function effectiveRoleFontFamily(master: Record<string, unknown> | undefined, role: FontRole): string | null {
  const familyRaw = master?.[`${role}Font`];
  if (validFontFamily(familyRaw)) return familyRaw;
  const fileRaw = master?.[`${role}FontFile`];
  if (typeof fileRaw === 'string') {
    const rel = parseFontAssetReference(fileRaw);
    if (rel) return derivedFontFamily(rel);
  }
  return null;
}

export function buildMasterFontFaceCss(
  master: Record<string, unknown> | undefined,
  resolveUrl: (relPath: string) => string | null,
): string {
  if (!master) return '';
  const rules: string[] = [];
  const emitted = new Set<string>();
  for (const role of fontRoles) {
    const fileRaw = master[`${role}FontFile`];
    if (typeof fileRaw !== 'string') continue;
    const rel = parseFontAssetReference(fileRaw);
    if (!rel) continue;
    const url = resolveUrl(rel);
    if (!url) continue;
    const family = effectiveRoleFontFamily(master, role) ?? derivedFontFamily(rel);
    if (family === 'system-ui' || family === 'ui-monospace') continue;
    const dedupeKey = `${family}::${url}`;
    if (emitted.has(dedupeKey)) continue;
    emitted.add(dedupeKey);
    const format = fontFormatHint(rel);
    rules.push(
      `@font-face { font-family: ${JSON.stringify(family)}; src: url("${url.replace(/"/g, '%22')}") format("${format}"); font-display: swap; }`,
    );
  }
  return rules.join('\n');
}
