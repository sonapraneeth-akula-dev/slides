import { describe, expect, test } from 'bun:test';
import { audienceProjection, compileDeck } from '../src/deck';
import { renderDeck } from '../src/presentation-model';
import { resolveTextDirection, textDirections } from '../src/slide-options';
import { setMaster, setSlideDir } from '../src/source-edit';

describe('RTL & BiDi Slide Support (B-13)', () => {
  test.each([...textDirections])('compiles, projects, and renders dir="%s" on master and slide', dir => {
    const src = [
      '---',
      'slides:',
      '  formatVersion: 1',
      `  master: { dir: "${dir}" }`,
      '---',
      `::slide{id="arabic" dir="${dir}"}`,
      '# مرحبا بالعالم',
    ].join('\n');
    const res = compileDeck(src);
    expect(res.diagnostics).toEqual([]);
    expect(res.deck?.master.dir).toBe(dir);
    expect(res.deck?.slides[0]?.dir).toBe(dir);
    expect(audienceProjection(res.deck!, 'arabic', 0).slide.dir).toBe(dir);
    expect(renderDeck(res.deck!).slides[0]?.dir).toBe(dir);
  });

  test('resolves slide dir override over master dir and rejects invalid values', () => {
    expect(resolveTextDirection(undefined, 'rtl')).toBe('rtl');
    expect(resolveTextDirection('ltr', 'rtl')).toBe('ltr');
    expect(resolveTextDirection('auto', 'ltr')).toBe('auto');
    expect(resolveTextDirection(undefined, undefined)).toBe('ltr');

    const badMaster = compileDeck('---\nslides:\n  formatVersion: 1\n  master: { dir: "vertical" }\n---\n::slide{id="s1"}\n# Hi\n');
    expect(badMaster.diagnostics.some(d => d.message.includes('Unknown dir'))).toBe(true);

    const badSlide = compileDeck('::slide{id="s1" dir="upside-down"}\n# Hi\n');
    expect(badSlide.diagnostics.some(d => d.message.includes('Unknown slide dir'))).toBe(true);
  });

  test('mutates and clears master and per-slide dir in source', () => {
    const base = '---\nslides:\n  formatVersion: 1\n---\n\n::slide{id="s1"}\n\n# One\n';
    const updated = setSlideDir(setMaster(base, 'dir', 'rtl'), 's1', 'auto');
    expect(updated).toContain('dir: "rtl"');
    expect(updated).toContain('dir="auto"');
    const cleared = setSlideDir(setMaster(updated, 'dir', undefined), 's1', undefined);
    expect(cleared).not.toContain('dir=');
    expect(cleared).not.toContain('dir:');
  });
});
