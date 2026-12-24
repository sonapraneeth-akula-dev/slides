export const MIN_SLIDE_DURATION = 0;
export const MAX_SLIDE_DURATION = 3600;

export function parseSlideDuration(raw: unknown): number | null {
  const num = typeof raw === 'number'
    ? raw
    : typeof raw === 'string' && raw.trim() !== ''
      ? Number(raw)
      : Number.NaN;
  if (!Number.isFinite(num) || num < MIN_SLIDE_DURATION || num > MAX_SLIDE_DURATION) return null;
  return Math.round(num * 100) / 100;
}

export function resolveAutoAdvanceDuration(slideDuration: unknown, masterDuration?: unknown): number | null {
  const perSlide = parseSlideDuration(slideDuration);
  if (perSlide !== null) {
    return perSlide > 0 ? perSlide : null;
  }
  const master = parseSlideDuration(masterDuration);
  if (master !== null && master > 0) return master;
  return null;
}

export type AutoAdvanceMove =
  | { readonly action: 'next' }
  | { readonly action: 'jump'; readonly slideId: string };

export function resolveNextAutoStep(
  slides: ReadonlyArray<{ readonly id: string; readonly reveals: readonly unknown[] | number }>,
  currentSlideId: string,
  currentStep: number,
  loop: boolean,
): AutoAdvanceMove | null {
  const idx = slides.findIndex(item => item.id === currentSlideId);
  if (idx < 0 || !slides.length) return null;
  const slide = slides[idx];
  const revealCount = typeof slide.reveals === 'number' ? slide.reveals : slide.reveals.length;
  if (currentStep < revealCount || idx < slides.length - 1) {
    return { action: 'next' };
  }
  if (loop) {
    return { action: 'jump', slideId: slides[0].id };
  }
  return null;
}
