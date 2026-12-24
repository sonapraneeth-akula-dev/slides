export type TimerPace = 'none' | 'on-track' | 'warning' | 'over';

export interface PresenterTimerState {
  readonly startedAt: number;
  readonly accumulatedMs: number;
  readonly paused: boolean;
  readonly targetMinutes: number;
  readonly showClock: boolean;
}

export function createTimerState(now: number, targetMinutes = 0, showClock = false): PresenterTimerState {
  return {
    startedAt: now,
    accumulatedMs: 0,
    paused: false,
    targetMinutes: Math.max(0, targetMinutes),
    showClock,
  };
}

export function elapsedSeconds(state: PresenterTimerState, now: number): number {
  const liveMs = state.paused ? 0 : Math.max(0, now - state.startedAt);
  return Math.floor((state.accumulatedMs + liveMs) / 1000);
}

export function toggleTimerPause(state: PresenterTimerState, now: number): PresenterTimerState {
  if (state.paused) {
    return { ...state, startedAt: now, paused: false };
  }
  return {
    ...state,
    accumulatedMs: state.accumulatedMs + Math.max(0, now - state.startedAt),
    startedAt: now,
    paused: true,
  };
}

export function resetTimer(state: PresenterTimerState, now: number): PresenterTimerState {
  return { ...state, startedAt: now, accumulatedMs: 0 };
}

export function setTimerTarget(state: PresenterTimerState, targetMinutes: number): PresenterTimerState {
  const normalized = Number.isFinite(targetMinutes) && targetMinutes > 0 ? targetMinutes : 0;
  return { ...state, targetMinutes: normalized };
}

export function toggleTimerClock(state: PresenterTimerState): PresenterTimerState {
  return { ...state, showClock: !state.showClock };
}

export function formatElapsed(seconds: number): string {
  const clamped = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function timerPace(seconds: number, targetMinutes: number): TimerPace {
  if (!Number.isFinite(targetMinutes) || targetMinutes <= 0) {
    return 'none';
  }
  const targetSeconds = targetMinutes * 60;
  if (seconds > targetSeconds) {
    return 'over';
  }
  if (seconds >= targetSeconds * 0.8) {
    return 'warning';
  }
  return 'on-track';
}

export function formatWallClock(date: Date): string {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}
