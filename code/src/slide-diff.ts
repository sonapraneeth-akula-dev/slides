import type { Deck, Slide } from './render';

export type SlideDiffStatus = 'added' | 'removed' | 'modified' | 'unchanged';

export interface SlideDiffEntry {
  readonly id: string;
  readonly title: string;
  readonly status: SlideDiffStatus;
  readonly changedFields: readonly string[];
  readonly baselineSlide?: Slide;
  readonly draftSlide?: Slide;
}

export interface SlideDiffSummary {
  readonly added: number;
  readonly removed: number;
  readonly modified: number;
  readonly unchanged: number;
  readonly masterChanged: boolean;
}

export interface DeckVisualDiff {
  readonly summary: SlideDiffSummary;
  readonly entries: readonly SlideDiffEntry[];
}

function stableJson(value: unknown): string {
  if (value === undefined) return 'undefined';
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).filter(k => record[k] !== undefined).toSorted();
  return `{${keys.map(k => `${JSON.stringify(k)}:${stableJson(record[k])}`).join(',')}}`;
}

function effectiveSlideHeading(slide: Slide): string {
  if (slide.title?.trim()) return slide.title.trim();
  const match = /^#{1,3}\s+(.+?)\s*$/m.exec(slide.body);
  return match ? match[1].replace(/[*_`~]/g, '').trim() : '';
}

export function diffSlideFields(before: Slide, after: Slide): string[] {
  const changed: string[] = [];
  if (
    effectiveSlideHeading(before) !== effectiveSlideHeading(after) ||
    Boolean(before.hideTitle) !== Boolean(after.hideTitle)
  ) {
    changed.push('title');
  }
  if (before.layout !== after.layout) {
    changed.push('layout');
  }
  if (
    before.body !== after.body ||
    stableJson(before.slots) !== stableJson(after.slots) ||
    stableJson(before.reveals) !== stableJson(after.reveals) ||
    stableJson(before.revealEffects ?? {}) !== stableJson(after.revealEffects ?? {}) ||
    (before.eyebrow ?? '') !== (after.eyebrow ?? '') ||
    (before.subtitle ?? '') !== (after.subtitle ?? '')
  ) {
    changed.push('content');
  }
  if (
    (before.theme ?? '') !== (after.theme ?? '') ||
    (before.background ?? '') !== (after.background ?? '') ||
    (before.backgroundImage ?? '') !== (after.backgroundImage ?? '') ||
    (before.backgroundScrim ?? null) !== (after.backgroundScrim ?? null) ||
    (before.accentBar ?? '') !== (after.accentBar ?? '')
  ) {
    changed.push('style');
  }
  if (
    (before.transition ?? '') !== (after.transition ?? '') ||
    (before.duration ?? null) !== (after.duration ?? null) ||
    (before.dir ?? '') !== (after.dir ?? '') ||
    (before.lineHeight ?? null) !== (after.lineHeight ?? null) ||
    (before.paragraphGap ?? null) !== (after.paragraphGap ?? null) ||
    (before.letterSpacing ?? null) !== (after.letterSpacing ?? null) ||
    Boolean(before.hidden) !== Boolean(after.hidden) ||
    (before.section ?? '') !== (after.section ?? '') ||
    (before.parent ?? '') !== (after.parent ?? '') ||
    stableJson(before.metadata ?? {}) !== stableJson(after.metadata ?? {})
  ) {
    changed.push('settings');
  }
  if ((before.notes ?? '') !== (after.notes ?? '')) {
    changed.push('notes');
  }
  return changed;
}

export function computeDeckVisualDiff(
  baselineDeck: Deck | null,
  draftDeck: Deck | null,
): DeckVisualDiff {
  const baselineSlides = baselineDeck?.slides ?? [];
  const draftSlides = draftDeck?.slides ?? [];
  const baselineById = new Map(baselineSlides.map(slide => [slide.id, slide]));
  const draftIds = new Set(draftSlides.map(slide => slide.id));

  const masterChanged = Boolean(
    baselineDeck &&
    draftDeck &&
    (
      baselineDeck.title !== draftDeck.title ||
      baselineDeck.theme !== draftDeck.theme ||
      stableJson(baselineDeck.master) !== stableJson(draftDeck.master)
    ),
  );

  // Group removed baseline slides by the next surviving baseline slide ID (or '__END__').
  const removedBeforeAnchor = new Map<string, Slide[]>();
  let pendingRemoved: Slide[] = [];
  for (const bSlide of baselineSlides) {
    if (!draftIds.has(bSlide.id)) {
      pendingRemoved.push(bSlide);
    } else if (pendingRemoved.length > 0) {
      removedBeforeAnchor.set(bSlide.id, pendingRemoved);
      pendingRemoved = [];
    }
  }
  if (pendingRemoved.length > 0) {
    removedBeforeAnchor.set('__END__', pendingRemoved);
  }

  const entries: SlideDiffEntry[] = [];
  let added = 0;
  let removed = 0;
  let modified = 0;
  let unchanged = 0;

  const pushRemoved = (slides: readonly Slide[] | undefined): void => {
    if (!slides) return;
    for (const bSlide of slides) {
      removed++;
      entries.push({
        id: bSlide.id,
        title: effectiveSlideHeading(bSlide) || bSlide.id,
        status: 'removed',
        changedFields: ['removed'],
        baselineSlide: bSlide,
      });
    }
  };

  for (const dSlide of draftSlides) {
    pushRemoved(removedBeforeAnchor.get(dSlide.id));
    removedBeforeAnchor.delete(dSlide.id);

    const bSlide = baselineById.get(dSlide.id);
    if (!bSlide) {
      added++;
      entries.push({
        id: dSlide.id,
        title: effectiveSlideHeading(dSlide) || dSlide.id,
        status: 'added',
        changedFields: ['added'],
        draftSlide: dSlide,
      });
      continue;
    }

    const changedFields = diffSlideFields(bSlide, dSlide);
    if (changedFields.length > 0) {
      modified++;
      entries.push({
        id: dSlide.id,
        title: effectiveSlideHeading(dSlide) || effectiveSlideHeading(bSlide) || dSlide.id,
        status: 'modified',
        changedFields,
        baselineSlide: bSlide,
        draftSlide: dSlide,
      });
    } else {
      unchanged++;
      entries.push({
        id: dSlide.id,
        title: effectiveSlideHeading(dSlide) || dSlide.id,
        status: 'unchanged',
        changedFields: [],
        baselineSlide: bSlide,
        draftSlide: dSlide,
      });
    }
  }

  pushRemoved(removedBeforeAnchor.get('__END__'));

  return {
    summary: { added, removed, modified, unchanged, masterChanged },
    entries,
  };
}
