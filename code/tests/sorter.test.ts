import { describe, expect, test } from 'bun:test';
import { compileDeck } from '../src/deck';
import { computeSorterDropSide, resolveSorterDropTarget } from '../src/sorter';
import { moveSlide } from '../src/source-edit';

describe('2D Slide Sorter Grid & Drag-Reorder (B-04)', () => {
  test('computes left/right drop half and moveSlide targets', () => {
    expect(computeSorterDropSide(110, 100, 200)).toBe('before');
    expect(computeSorterDropSide(250, 100, 200)).toBe('after');
    expect(resolveSorterDropTarget('s1', 's1', 'after')).toBeNull();
    expect(resolveSorterDropTarget('s1', 's2', 'before')).toEqual({ beforeSlideId: 's2' });
    expect(resolveSorterDropTarget('s1', 's2', 'after')).toEqual({ afterSlideId: 's2' });
    expect(resolveSorterDropTarget('s1', 's2')).toEqual({ overSlideId: 's2' });
  });

  test('reorders slides forward and backward with afterSlideId and overSlideId while keeping child subtrees intact', () => {
    const source = [
      '::slide{id="one"}',
      '# One',
      '',
      '::slide{id="one-child" parent="one"}',
      '# One Child',
      '',
      '::slide{id="two"}',
      '# Two',
      '',
      '::slide{id="three"}',
      '# Three',
      '',
    ].join('\n');

    const draggedAfterLast = moveSlide(source, 'one', { afterSlideId: 'three' });
    expect(compileDeck(draggedAfterLast).deck?.slides.map(s => s.id)).toEqual(['two', 'three', 'one', 'one-child']);

    const draggedOverMiddle = moveSlide(source, 'one', { overSlideId: 'two' });
    expect(compileDeck(draggedOverMiddle).deck?.slides.map(s => s.id)).toEqual(['two', 'one', 'one-child', 'three']);

    const draggedBackOverFirst = moveSlide(draggedAfterLast, 'one', { overSlideId: 'two' });
    expect(compileDeck(draggedBackOverFirst).deck?.slides.map(s => s.id)).toEqual(['one', 'one-child', 'two', 'three']);

    expect(() => moveSlide(source, 'one-child', { afterSlideId: 'three' }))
      .toThrow('Slides can only be reordered within the same parent level.');
  });
});
