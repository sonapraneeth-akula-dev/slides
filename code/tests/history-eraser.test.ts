import { describe, expect, test } from 'bun:test';
import {
  canRedo,
  canUndo,
  createHistory,
  findEraseStrokeIndex,
  pushHistory,
  redoHistory,
  undoHistory,
  type HitTestableStroke,
} from '../src/history';

describe('bounded editor history stack and stroke eraser geometry', () => {
  test('pushes, deduplicates, bounds past snapshots, and supports undo/redo chains', () => {
    let history = createHistory('v0', 3);
    expect(canUndo(history)).toBe(false);
    expect(canRedo(history)).toBe(false);

    history = pushHistory(history, 'v0');
    expect(history.past).toEqual([]);

    history = pushHistory(pushHistory(pushHistory(pushHistory(history, 'v1'), 'v2'), 'v3'), 'v4');
    expect(history.present).toBe('v4');
    expect(history.past).toEqual(['v1', 'v2', 'v3']);

    history = undoHistory(undoHistory(history));
    expect(history.present).toBe('v2');
    expect(canUndo(history)).toBe(true);
    expect(canRedo(history)).toBe(true);

    history = redoHistory(history);
    expect(history.present).toBe('v3');

    history = pushHistory(history, 'v5');
    expect(history.present).toBe('v5');
    expect(canRedo(history)).toBe(false);
  });

  test('finds topmost visible stroke intersecting eraser radius while ignoring future steps or other slides', () => {
    const strokes: readonly HitTestableStroke[] = [
      { slideId: 's1', step: 0, width: 5, points: [{ x: 0.1, y: 0.1 }, { x: 0.5, y: 0.1 }] },
      { slideId: 's1', step: 0, width: 5, points: [{ x: 0.3, y: 0.05 }, { x: 0.3, y: 0.3 }] },
      { slideId: 's1', step: 2, width: 8, points: [{ x: 0.3, y: 0.1 }, { x: 0.6, y: 0.1 }] },
      { slideId: 's2', step: 0, width: 8, points: [{ x: 0.3, y: 0.1 }, { x: 0.6, y: 0.1 }] },
    ];

    // At intersection (0.3, 0.1) on step 1, topmost eligible stroke is index 1 (step 2 and s2 ignored)
    expect(findEraseStrokeIndex(strokes, 's1', 1, { x: 0.3, y: 0.1 })).toBe(1);
    // Near first stroke only
    expect(findEraseStrokeIndex(strokes, 's1', 1, { x: 0.15, y: 0.11 })).toBe(0);
    // Far from all strokes
    expect(findEraseStrokeIndex(strokes, 's1', 1, { x: 0.9, y: 0.9 })).toBe(-1);
  });
});
