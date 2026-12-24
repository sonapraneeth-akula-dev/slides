import { describe, expect, test } from 'bun:test';
import { audienceProjection, compileDeck } from '../src/deck';
import { parseSlideDuration, resolveAutoAdvanceDuration, resolveNextAutoStep } from '../src/kiosk';
import { setMaster, setSlideDuration } from '../src/source-edit';

describe('Auto-Advance Timings & Kiosk Loop Mode (B-12)', () => {
  test('parses and resolves per-slide and master auto-advance durations including explicit 0 manual override', () => {
    expect(parseSlideDuration(15)).toBe(15);
    expect(parseSlideDuration('7.5')).toBe(7.5);
    expect(parseSlideDuration(0)).toBe(0);
    expect(parseSlideDuration(-1)).toBeNull();
    expect(parseSlideDuration(5000)).toBeNull();

    expect(resolveAutoAdvanceDuration(undefined, 10)).toBe(10);
    expect(resolveAutoAdvanceDuration(4, 10)).toBe(4);
    expect(resolveAutoAdvanceDuration(0, 10)).toBeNull();
    expect(resolveAutoAdvanceDuration(undefined, undefined)).toBeNull();
  });

  test('computes next auto step across reveals, slides, and kiosk loop wraparound', () => {
    const slides = [
      { id: 'intro', reveals: 1 },
      { id: 'outro', reveals: 0 },
    ];
    expect(resolveNextAutoStep(slides, 'intro', 0, false)).toEqual({ action: 'next' });
    expect(resolveNextAutoStep(slides, 'intro', 1, false)).toEqual({ action: 'next' });
    expect(resolveNextAutoStep(slides, 'outro', 0, false)).toBeNull();
    expect(resolveNextAutoStep(slides, 'outro', 0, true)).toEqual({ action: 'jump', slideId: 'intro' });
  });

  test('compiles, projects, and edits master duration/loop and per-slide duration', () => {
    const base = '---\nslides:\n  formatVersion: 1\n---\n\n::slide{id="s1"}\n\n# Booth Slide\n';
    let updated = setMaster(base, 'duration', 8);
    updated = setMaster(updated, 'loop', true);
    updated = setSlideDuration(updated, 's1', 12);

    const compiled = compileDeck(updated);
    expect(compiled.diagnostics).toEqual([]);
    expect(compiled.deck?.master.duration).toBe(8);
    expect(compiled.deck?.master.loop).toBe(true);
    expect(compiled.deck?.slides[0]?.duration).toBe(12);

    const projected = audienceProjection(compiled.deck!, 's1', 0);
    expect(projected.slide.duration).toBe(12);

    const bad = compileDeck('::slide{id="s1" duration="-5"}\n# Bad\n');
    expect(bad.diagnostics.some(d => d.message.includes('Slide duration must be between 0 and 3600'))).toBe(true);
  });
});
