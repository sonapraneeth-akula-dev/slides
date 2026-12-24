import { describe, expect, test } from 'bun:test';
import { compileDeck, playableDeck } from '../src/deck';
import { deleteSlide, duplicateSlide, moveSlide, setSlideHidden } from '../src/source-edit';

describe('outline slide lifecycle: duplicate, delete, reorder, and hidden slides', () => {
  const baseSource = [
    '---',
    'slides:',
    '  formatVersion: 1',
    '---',
    '',
    '::slide{id="intro"}',
    '# Intro',
    '',
    '::slide{id="detail" parent="intro"}',
    '## Detail',
    '',
    '::slide{id="outro"}',
    '# Outro',
  ].join('\r\n');

  test('duplicates a slide with a unique -copy id after its subtree and preserves CRLF', () => {
    const dup1 = duplicateSlide(baseSource, 'intro');
    expect(dup1.id).toBe('intro-copy');
    expect(dup1.text.includes('\r\n')).toBe(true);
    const compiled1 = compileDeck(dup1.text);
    expect(compiled1.diagnostics).toEqual([]);
    expect(compiled1.deck?.slides.map(s => s.id)).toEqual(['intro', 'detail', 'intro-copy', 'outro']);

    const dup2 = duplicateSlide(dup1.text, 'intro');
    expect(dup2.id).toBe('intro-copy-2');
    expect(compileDeck(dup2.text).diagnostics).toEqual([]);
  });

  test('deletes a parent slide cleanly by promoting its children and guards single-slide decks', () => {
    const deleted = deleteSlide(baseSource, 'intro');
    expect(deleted.nextSelectedId).toBe('detail');
    const compiled = compileDeck(deleted.text);
    expect(compiled.diagnostics).toEqual([]);
    expect(compiled.deck?.slides.map(s => ({ id: s.id, parent: s.parent }))).toEqual([
      { id: 'detail', parent: null },
      { id: 'outro', parent: null },
    ]);

    const afterSecond = deleteSlide(deleted.text, 'detail');
    expect(() => deleteSlide(afterSecond.text, 'outro')).toThrow('at least one slide');
  });

  test('moves slides and their subtrees up, down, and before a sibling', () => {
    const movedDown = moveSlide(baseSource, 'intro', 'down');
    expect(compileDeck(movedDown).deck?.slides.map(s => s.id)).toEqual(['outro', 'intro', 'detail']);

    const movedUp = moveSlide(movedDown, 'intro', 'up');
    expect(compileDeck(movedUp).deck?.slides.map(s => s.id)).toEqual(['intro', 'detail', 'outro']);

    const dragged = moveSlide(movedDown, 'intro', { beforeSlideId: 'outro' });
    expect(compileDeck(dragged).deck?.slides.map(s => s.id)).toEqual(['intro', 'detail', 'outro']);
  });

  test('marks slides hidden in source while keeping them in editor compilation and skipping in playableDeck', () => {
    const hiddenIntro = setSlideHidden(baseSource, 'intro', true);
    const compiled = compileDeck(hiddenIntro);
    expect(compiled.diagnostics).toEqual([]);
    expect(compiled.deck?.slides).toHaveLength(3);
    expect(compiled.deck?.slides[0]?.hidden).toBe(true);

    const playable = playableDeck(compiled.deck!);
    expect(playable.slides.map(s => ({ id: s.id, parent: s.parent, number: s.number, index: s.index }))).toEqual([
      { id: 'detail', parent: null, number: '1', index: 0 },
      { id: 'outro', parent: null, number: '2', index: 1 },
    ]);

    const unhidden = setSlideHidden(hiddenIntro, 'intro', false);
    expect(compileDeck(unhidden).deck?.slides[0]?.hidden).toBeUndefined();
  });
});
