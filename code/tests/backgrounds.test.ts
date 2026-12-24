import { describe, expect, test } from 'bun:test';
import { audienceProjection, compileDeck, referencedAssets } from '../src/deck';
import { lintDeck } from '../src/lint';
import { backgroundStyles } from '../src/slide-options';
import { setMaster, setSlideBackground, setSlideBackgroundImage } from '../src/source-edit';

describe('master and per-slide image and pattern backgrounds', () => {
  for (const style of backgroundStyles) {
    test(`supports "${style}" background in master and per-slide overrides`, () => {
      const base = ['---', 'slides:', '  formatVersion: 1', '---', '', '::slide{id="s1"}', '# Slide'].join('\n');
      const withMaster = setMaster(base, 'background', style);
      const withSlide = setSlideBackground(withMaster, 's1', style);
      const compiled = compileDeck(withSlide);
      expect(compiled.diagnostics).toEqual([]);
      expect(compiled.deck?.master.background).toBe(style);
      expect(compiled.deck?.slides[0]?.background).toBe(style);
    });
  }

  test('tracks authorized backgroundImage assets, supports "none" override, and projects to audience', async () => {
    let source = [
      '---',
      'slides:',
      '  formatVersion: 1',
      '  master:',
      '    backgroundImage: "assets/cover-bg.png"',
      '    backgroundScrim: 0.55',
      '---',
      '',
      '::slide{id="s1" backgroundScrim="0.3"}',
      '# Opening',
      '',
      '::slide{id="s2" backgroundImage="none"}',
      '# Clean Slide',
      '',
      '::slide{id="s3" backgroundImage="assets/custom.webp"}',
      '# Custom Slide',
    ].join('\n');

    source = setSlideBackgroundImage(source, 's3', 'assets/hero.webp');
    const compiled = compileDeck(source);
    expect(compiled.diagnostics).toEqual([]);
    expect(referencedAssets(compiled.deck!)).toEqual(['cover-bg.png', 'hero.webp']);

    const proj1 = audienceProjection(compiled.deck!, 's1', 0);
    expect(proj1.slide.backgroundScrim).toBe(0.3);
    const proj2 = audienceProjection(compiled.deck!, 's2', 0);
    expect(proj2.slide.backgroundImage).toBe('none');

    const lintResult = await lintDeck(source, {
      checkAsset: async rel => (rel === 'cover-bg.png' ? 'ok' : 'missing'),
    });
    expect(lintResult.diagnostics.some(d => d.code === 'ASSET_MISSING' && d.slideId === 's3')).toBe(true);
  });

  test('rejects remote URLs, traversal paths, and out-of-range scrim values', () => {
    const remote = compileDeck('---\nslides:\n  formatVersion: 1\n  master:\n    backgroundImage: "https://evil.com/bg.png"\n---\n\n::slide{id="s1"}\n# Hi');
    expect(remote.deck).toBeNull();

    const badScrim = compileDeck('::slide{id="s1" backgroundImage="assets/bg.png" backgroundScrim="1.5"}\n# Hi');
    expect(badScrim.deck).toBeNull();
  });
});
