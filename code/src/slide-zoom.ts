export interface ZoomDirectiveRef {
  readonly kind: 'slide' | 'section';
  readonly target: string;
  readonly title?: string;
  readonly tone?: string;
}

const SLIDE_ZOOM_RE = /<(SlideZoom|SectionZoom)((?:\s+[a-z]+="[^"<>{}]*")+)\s*\/>/g;

export function extractZoomDirectives(text: string): Array<ZoomDirectiveRef & { readonly index: number }> {
  const stripped = text.replace(/`+[^`]*`+/g, m => ' '.repeat(m.length));
  const found: Array<ZoomDirectiveRef & { readonly index: number }> = [];
  for (const match of stripped.matchAll(SLIDE_ZOOM_RE)) {
    const tag = match[1];
    const attrs = Object.fromEntries([...match[2].matchAll(/([a-z]+)="([^"]*)"/g)].map(a => [a[1], a[2]]));
    if (tag === 'SlideZoom' && attrs.to) {
      found.push({
        kind: 'slide',
        target: attrs.to.trim(),
        ...(attrs.title ? { title: attrs.title.trim() } : {}),
        ...(attrs.tone ? { tone: attrs.tone.trim() } : {}),
        index: match.index ?? 0,
      });
    } else if (tag === 'SectionZoom' && (attrs.section || attrs.to)) {
      found.push({
        kind: attrs.section ? 'section' : 'slide',
        target: (attrs.section || attrs.to).trim(),
        ...(attrs.title ? { title: attrs.title.trim() } : {}),
        ...(attrs.tone ? { tone: attrs.tone.trim() } : {}),
        index: match.index ?? 0,
      });
    }
  }
  return found;
}

export function resolveZoomTargetSlide<T extends { readonly id: string; readonly section?: string; readonly hidden?: boolean }>(
  slides: readonly T[],
  kind: 'slide' | 'section',
  target: string,
): T | undefined {
  if (!target) return undefined;
  if (kind === 'slide') {
    return slides.find(s => s.id === target && !s.hidden) ?? slides.find(s => s.id === target);
  }
  const needle = target.trim().toLowerCase();
  return slides.find(s => !s.hidden && s.section?.trim().toLowerCase() === needle)
    ?? slides.find(s => s.section?.trim().toLowerCase() === needle);
}
