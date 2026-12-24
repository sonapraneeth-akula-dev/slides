import type { SlideMoveTarget } from './source-edit';

export type SorterDropSide = 'before' | 'after';

export function computeSorterDropSide(pointerX: number, rectLeft: number, rectWidth: number): SorterDropSide {
  if (!Number.isFinite(pointerX) || !Number.isFinite(rectLeft) || !Number.isFinite(rectWidth) || rectWidth <= 0) {
    return 'before';
  }
  return pointerX > rectLeft + rectWidth / 2 ? 'after' : 'before';
}

export function resolveSorterDropTarget(
  draggedSlideId: string,
  targetSlideId: string,
  side?: SorterDropSide,
): SlideMoveTarget | null {
  if (!draggedSlideId || !targetSlideId || draggedSlideId === targetSlideId) return null;
  if (side === 'before') return { beforeSlideId: targetSlideId };
  if (side === 'after') return { afterSlideId: targetSlideId };
  return { overSlideId: targetSlideId };
}
