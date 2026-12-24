export interface HistoryState<T> {
  readonly past: readonly T[];
  readonly present: T;
  readonly future: readonly T[];
  readonly limit: number;
}

export function createHistory<T>(initial: T, limit = 100): HistoryState<T> {
  return { past: [], present: initial, future: [], limit: Math.max(1, limit) };
}

export function pushHistory<T>(state: HistoryState<T>, next: T): HistoryState<T> {
  if (Object.is(state.present, next)) {
    return state;
  }
  const combined = [...state.past, state.present];
  const past = combined.length > state.limit ? combined.slice(combined.length - state.limit) : combined;
  return { past, present: next, future: [], limit: state.limit };
}

export function undoHistory<T>(state: HistoryState<T>): HistoryState<T> {
  if (state.past.length === 0) {
    return state;
  }
  const previous = state.past[state.past.length - 1];
  return {
    past: state.past.slice(0, -1),
    present: previous,
    future: [state.present, ...state.future],
    limit: state.limit,
  };
}

export function redoHistory<T>(state: HistoryState<T>): HistoryState<T> {
  if (state.future.length === 0) {
    return state;
  }
  const [next, ...remaining] = state.future;
  const combined = [...state.past, state.present];
  const past = combined.length > state.limit ? combined.slice(combined.length - state.limit) : combined;
  return { past, present: next, future: remaining, limit: state.limit };
}

export function canUndo<T>(state: HistoryState<T>): boolean {
  return state.past.length > 0;
}

export function canRedo<T>(state: HistoryState<T>): boolean {
  return state.future.length > 0;
}

export interface NormalizedPoint {
  readonly x: number;
  readonly y: number;
}

export interface HitTestableStroke {
  readonly slideId: string;
  readonly step: number;
  readonly width: number;
  readonly points: readonly NormalizedPoint[];
}

export function pointToSegmentDistance(point: NormalizedPoint, a: NormalizedPoint, b: NormalizedPoint): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSq = dx * dx + dy * dy;
  if (lengthSq === 0) {
    return Math.hypot(point.x - a.x, point.y - a.y);
  }
  const proj = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSq));
  return Math.hypot(point.x - (a.x + proj * dx), point.y - (a.y + proj * dy));
}

export function findEraseStrokeIndex(
  strokes: readonly HitTestableStroke[],
  slideId: string,
  step: number,
  point: NormalizedPoint,
  baseRadius = 0.025,
): number {
  for (let idx = strokes.length - 1; idx >= 0; idx--) {
    const stroke = strokes[idx];
    if (stroke.slideId !== slideId || stroke.step > step || stroke.points.length === 0) {
      continue;
    }
    const threshold = Math.max(baseRadius, (stroke.width / 1000) * 1.5);
    if (stroke.points.length === 1) {
      if (Math.hypot(point.x - stroke.points[0].x, point.y - stroke.points[0].y) <= threshold) {
        return idx;
      }
      continue;
    }
    for (let seg = 1; seg < stroke.points.length; seg++) {
      if (pointToSegmentDistance(point, stroke.points[seg - 1], stroke.points[seg]) <= threshold) {
        return idx;
      }
    }
  }
  return -1;
}
