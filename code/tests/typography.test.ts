import { describe, expect, test } from 'bun:test';
import { audienceProjection, compileDeck } from '../src/deck';
import { renderDeck } from '../src/presentation-model';
import { parseTypographySpacing } from '../src/slide-options';
import { setMaster, setSlideSpacing } from '../src/source-edit';

describe('Typography Spacing Controls (B-03)', () => {
  test('validates lineHeight, paragraphGap, and letterSpacing bounds', () => {
    expect(parseTypographySpacing('lineHeight', 1.5)).toBe(1.5);
    expect(parseTypographySpacing('lineHeight', '1.8')).toBe(1.8);
    expect(parseTypographySpacing('lineHeight', 0.8)).toBeNull();
    expect(parseTypographySpacing('lineHeight', 2.5)).toBeNull();

    expect(parseTypographySpacing('paragraphGap', 0)).toBe(0);
    expect(parseTypographySpacing('paragraphGap', 1.25)).toBe(1.25);
    expect(parseTypographySpacing('paragraphGap', -0.1)).toBeNull();
    expect(parseTypographySpacing('paragraphGap', 3.1)).toBeNull();

    expect(parseTypographySpacing('letterSpacing', -0.05)).toBe(-0.05);
    expect(parseTypographySpacing('letterSpacing', 0.15)).toBe(0.15);
    expect(parseTypographySpacing('letterSpacing', -0.2)).toBeNull();
    expect(parseTypographySpacing('letterSpacing', 0.4)).toBeNull();
  });

  test('compiles and projects master and per-slide typography spacing tokens', () => {
    const source = [
      '---',
      'slides:',
      '  formatVersion: 1',
      '  master:',
      '    lineHeight: 1.55',
      '    paragraphGap: 0.9',
      '    letterSpacing: 0.02',
      '---',
      '::slide{id="tight" lineHeight="1.2" paragraphGap="0.4" letterSpacing="-0.02"}',
      '# Tight Slide',
      '',
      'Paragraph one.',
    ].join('\n');
    const result = compileDeck(source);
    expect(result.diagnostics).toEqual([]);
    expect(result.deck?.master.lineHeight).toBe(1.55);
    expect(result.deck?.master.paragraphGap).toBe(0.9);
    expect(result.deck?.master.letterSpacing).toBe(0.02);
    expect(result.deck?.slides[0]).toMatchObject({
      lineHeight: 1.2,
      paragraphGap: 0.4,
      letterSpacing: -0.02,
    });

    const projected = audienceProjection(result.deck!, 'tight', 0);
    expect(projected.slide).toMatchObject({
      lineHeight: 1.2,
      paragraphGap: 0.4,
      letterSpacing: -0.02,
    });

    const rendered = renderDeck(result.deck!);
    expect(rendered.slides[0]).toMatchObject({
      lineHeight: 1.2,
      paragraphGap: 0.4,
      letterSpacing: -0.02,
    });
  });

  test('reports diagnostics for out-of-range master or slide typography spacing', () => {
    const badMaster = compileDeck('---\nslides:\n  formatVersion: 1\n  master:\n    lineHeight: 3.5\n---\n::slide{id="s1"}\n# Hi\n');
    expect(badMaster.diagnostics.some(d => d.message.includes('lineHeight must be between 1 and 2.4'))).toBe(true);

    const badSlide = compileDeck('::slide{id="s1" letterSpacing="0.9"}\n# Hi\n');
    expect(badSlide.diagnostics.some(d => d.message.includes('Slide letterSpacing must be between -0.1 and 0.3'))).toBe(true);
  });

  test('mutates and clears master and per-slide spacing in source', () => {
    const base = '---\nslides:\n  formatVersion: 1\n---\n\n::slide{id="s1"}\n\n# One\n';
    let updated = setMaster(base, 'lineHeight', 1.6);
    updated = setMaster(updated, 'paragraphGap', 0.8);
    updated = setMaster(updated, 'letterSpacing', 0.03);
    updated = setSlideSpacing(updated, 's1', 'lineHeight', 1.25);
    expect(updated).toContain('lineHeight: 1.6');
    expect(updated).toContain('paragraphGap: 0.8');
    expect(updated).toContain('letterSpacing: 0.03');
    expect(updated).toContain('lineHeight="1.25"');

    const cleared = setSlideSpacing(setMaster(updated, 'lineHeight', undefined), 's1', 'lineHeight', undefined);
    expect(cleared).not.toContain('lineHeight=');
    expect(cleared).not.toContain('lineHeight:');

    expect(() => setMaster(base, 'lineHeight', 9)).toThrow('lineHeight must be between 1 and 2.4');
    expect(() => setSlideSpacing(base, 's1', 'paragraphGap', -1)).toThrow('Slide paragraphGap must be between 0 and 3');
  });
});
