import { formatElapsed } from './presenter-timer';
import { setSlideDuration } from './source-edit';

export interface RehearsalState {
  readonly active: boolean;
  readonly currentSlideId: string | null;
  readonly enteredAtMs: number;
  readonly accumulatedMs: Readonly<Record<string, number>>;
  readonly visitOrder: readonly string[];
}

export interface RehearsalSplitEntry {
  readonly slideId: string;
  readonly title: string;
  readonly elapsedMs: number;
  readonly seconds: number;
  readonly formatted: string;
  readonly isCurrent: boolean;
}

export interface RehearsalSummary {
  readonly active: boolean;
  readonly totalMs: number;
  readonly totalFormatted: string;
  readonly splits: readonly RehearsalSplitEntry[];
}

const WEBM_MIME_CANDIDATES = [
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
] as const;

export function createRehearsalState(initialSlideId: string | null = null, nowMs = 0): RehearsalState {
  return {
    active: false,
    currentSlideId: initialSlideId,
    enteredAtMs: nowMs,
    accumulatedMs: {},
    visitOrder: initialSlideId ? [initialSlideId] : [],
  };
}

function flushElapsed(state: RehearsalState, nowMs: number): Record<string, number> {
  const next = { ...state.accumulatedMs };
  if (state.active && state.currentSlideId) {
    const delta = Math.max(0, nowMs - state.enteredAtMs);
    next[state.currentSlideId] = (next[state.currentSlideId] ?? 0) + delta;
  }
  return next;
}

export function startRehearsal(state: RehearsalState, slideId: string, nowMs: number): RehearsalState {
  const accumulatedMs = state.active ? flushElapsed(state, nowMs) : { ...state.accumulatedMs };
  const visitOrder = state.visitOrder.includes(slideId)
    ? state.visitOrder
    : [...state.visitOrder, slideId];
  return {
    active: true,
    currentSlideId: slideId,
    enteredAtMs: nowMs,
    accumulatedMs,
    visitOrder,
  };
}

export function pauseRehearsal(state: RehearsalState, nowMs: number): RehearsalState {
  if (!state.active) return state;
  return {
    ...state,
    active: false,
    enteredAtMs: nowMs,
    accumulatedMs: flushElapsed(state, nowMs),
  };
}

export function transitionRehearsalSlide(
  state: RehearsalState,
  nextSlideId: string,
  nowMs: number,
): RehearsalState {
  if (state.currentSlideId === nextSlideId) return state;
  const accumulatedMs = flushElapsed(state, nowMs);
  const visitOrder = state.visitOrder.includes(nextSlideId)
    ? state.visitOrder
    : [...state.visitOrder, nextSlideId];
  return {
    ...state,
    currentSlideId: nextSlideId,
    enteredAtMs: nowMs,
    accumulatedMs,
    visitOrder,
  };
}

export function resetRehearsal(
  slideId: string | null,
  nowMs: number,
  keepActive = false,
): RehearsalState {
  return {
    active: keepActive,
    currentSlideId: slideId,
    enteredAtMs: nowMs,
    accumulatedMs: {},
    visitOrder: slideId ? [slideId] : [],
  };
}

export function snapshotRehearsalSplits(
  state: RehearsalState,
  slideTitles: Readonly<Record<string, string>>,
  nowMs: number,
): RehearsalSummary {
  const liveAccumulated = flushElapsed(state, nowMs);
  let totalMs = 0;
  const splits: RehearsalSplitEntry[] = [];

  for (const slideId of state.visitOrder) {
    const elapsedMs = liveAccumulated[slideId] ?? 0;
    if (elapsedMs <= 0 && slideId !== state.currentSlideId) continue;
    totalMs += elapsedMs;
    const seconds = Math.max(1, Math.round(elapsedMs / 1000));
    splits.push({
      slideId,
      title: slideTitles[slideId] || slideId,
      elapsedMs,
      seconds,
      formatted: formatElapsed(Math.floor(elapsedMs / 1000)),
      isCurrent: state.active && state.currentSlideId === slideId,
    });
  }

  return {
    active: state.active,
    totalMs,
    totalFormatted: formatElapsed(Math.floor(totalMs / 1000)),
    splits,
  };
}

export function applyRehearsedDurationsToSource(
  source: string,
  summary: RehearsalSummary,
): { text: string; updatedSlideIds: string[] } {
  let text = source;
  const updatedSlideIds: string[] = [];
  for (const split of summary.splits) {
    if (split.elapsedMs < 500) continue;
    const clampedSec = Math.min(3600, Math.max(1, Math.round(split.elapsedMs / 1000)));
    try {
      text = setSlideDuration(text, split.slideId, clampedSec);
      updatedSlideIds.push(split.slideId);
    } catch {
      // Skip slides removed or renamed in source.
    }
  }
  return { text, updatedSlideIds };
}

export function pickSupportedRecordingMime(isSupported: (mime: string) => boolean): string {
  for (const candidate of WEBM_MIME_CANDIDATES) {
    if (isSupported(candidate)) return candidate;
  }
  return 'video/webm';
}

export function recordingFilename(deckTitle: string): string {
  const slug = deckTitle.trim().replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'presentation';
  return `${slug}-recording.webm`;
}
