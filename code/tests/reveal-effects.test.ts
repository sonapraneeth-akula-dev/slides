import { describe, expect, test } from 'bun:test';
import { audienceProjection, compileDeck } from '../src/deck';
import { renderDeck } from '../src/presentation-model';
import { markdown } from '../src/render';
import { revealEffects } from '../src/slide-options';

describe('Declarative Fragment Reveal Effects & Arrow Draw (B-10)', () => {
  test.each(revealEffects.filter(e => e !== 'none'))('compiles and projects reveal effect "%s"', effect => {
    const source = [
      '::slide{id="s1"}',
      '# Title',
      `:::reveal{step="1" effect="${effect}"}`,
      'First step content.',
      ':::',
    ].join('\n');
    const result = compileDeck(source);
    expect(result.diagnostics).toEqual([]);
    expect(result.deck?.slides[0]?.revealEffects).toEqual({ 1: effect });

    const projected = audienceProjection(result.deck!, 's1', 1);
    expect(projected.slide.revealEffects).toEqual({ 1: effect });

    const rendered = renderDeck(result.deck!);
    expect(rendered.slides[0]?.revealEffects).toEqual({ 1: effect });
  });

  test('rejects unknown reveal effect or extra attributes on :::reveal', () => {
    const badEffect = compileDeck('::slide{id="s1"}\n:::reveal{step="1" effect="bounce3d"}\nHi\n:::\n');
    expect(badEffect.diagnostics.some(d => d.message.includes('Invalid container directive'))).toBe(true);

    const extraAttr = compileDeck('::slide{id="s1"}\n:::reveal{step="1" delay="500"}\nHi\n:::\n');
    expect(extraAttr.diagnostics.some(d => d.message.includes('Invalid container directive'))).toBe(true);
  });

  test('parses animate="draw" on <Flow> and <Arrow /> components', () => {
    const domMock = typeof document !== 'undefined';
    if (!domMock) {
      // Verify compilation accepts <Flow animate="draw"> and <Arrow animate="draw" />
      const res = compileDeck([
        '::slide{id="flow-slide"}',
        '<Flow animate="draw">',
        '<Step id="a" title="Ingest">Input</Step>',
        '<Step id="b" title="Store">Output</Step>',
        '<Arrow from="a" to="b" animate="draw" />',
        '</Flow>',
      ].join('\n'));
      expect(res.diagnostics).toEqual([]);
    } else {
      const el = markdown('<Flow animate="draw">\n<Step id="a" title="A">1</Step>\n<Step id="b" title="B">2</Step>\n<Arrow from="a" to="b" animate="draw" />\n</Flow>');
      expect(el.innerHTML).toContain('data-animate="draw"');
    }
  });
});
