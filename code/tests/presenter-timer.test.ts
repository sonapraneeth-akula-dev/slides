import { describe, expect, test } from 'bun:test';
import {
  createTimerState,
  elapsedSeconds,
  formatElapsed,
  formatWallClock,
  resetTimer,
  setTimerTarget,
  timerPace,
  toggleTimerClock,
  toggleTimerPause,
  type TimerPace,
} from '../src/presenter-timer';

describe('presenter timer state and pace indicators', () => {
  test('pauses, resumes, resets, and toggles wall clock deterministically', () => {
    let state = createTimerState(1_000, 10, false);
    expect(elapsedSeconds(state, 66_000)).toBe(65);

    state = toggleTimerPause(state, 66_000);
    expect(state.paused).toBe(true);
    expect(elapsedSeconds(state, 120_000)).toBe(65);

    state = toggleTimerPause(state, 120_000);
    expect(state.paused).toBe(false);
    expect(elapsedSeconds(state, 135_500)).toBe(80);

    state = resetTimer(state, 135_500);
    expect(elapsedSeconds(state, 135_500)).toBe(0);
    expect(elapsedSeconds(state, 140_500)).toBe(5);

    state = toggleTimerClock(state);
    expect(state.showClock).toBe(true);
    state = setTimerTarget(state, -5);
    expect(state.targetMinutes).toBe(0);
  });

  const paceCases: ReadonlyArray<{ seconds: number; targetMinutes: number; expected: TimerPace }> = [
    { seconds: 900, targetMinutes: 0, expected: 'none' },
    { seconds: 0, targetMinutes: 10, expected: 'on-track' },
    { seconds: 479, targetMinutes: 10, expected: 'on-track' },
    { seconds: 480, targetMinutes: 10, expected: 'warning' },
    { seconds: 600, targetMinutes: 10, expected: 'warning' },
    { seconds: 601, targetMinutes: 10, expected: 'over' },
  ];

  for (const { seconds, targetMinutes, expected } of paceCases) {
    test(`maps ${seconds}s against ${targetMinutes}m target to ${expected}`, () => {
      expect(timerPace(seconds, targetMinutes)).toBe(expected);
    });
  }

  const formatCases: ReadonlyArray<{ seconds: number; expected: string }> = [
    { seconds: -4, expected: '00:00' },
    { seconds: 0, expected: '00:00' },
    { seconds: 65, expected: '01:05' },
    { seconds: 3725, expected: '62:05' },
  ];

  for (const { seconds, expected } of formatCases) {
    test(`formats ${seconds}s as ${expected}`, () => {
      expect(formatElapsed(seconds)).toBe(expected);
    });
  }

  test('formats 24-hour wall clock with leading zeros', () => {
    expect(formatWallClock(new Date(2026, 11, 24, 9, 5, 42))).toBe('09:05');
    expect(formatWallClock(new Date(2026, 11, 24, 18, 45, 0))).toBe('18:45');
  });
});
