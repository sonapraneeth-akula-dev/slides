import { describe, expect, test } from 'bun:test';
import { compileDeck } from '../src/deck';
import { aspectRatios, aspectRatioSpecs, resolveAspectRatio } from '../src/slide-options';
import { setMaster } from '../src/source-edit';

describe('configurable slide aspect ratios', () => {
  for (const ratio of aspectRatios) {
    test(`compiles, round-trips, and resolves geometry for ${ratio}`, () => {
      const base = ['---', 'slides:', '  formatVersion: 1', '---', '', '::slide{id="s1"}', '# Ratio'].join('\n');
      const updated = setMaster(base, 'aspectRatio', ratio);
      const compiled = compileDeck(updated);
      expect(compiled.diagnostics).toEqual([]);
      expect(compiled.deck?.master.aspectRatio).toBe(ratio);

      const spec = resolveAspectRatio(ratio);
      expect(spec).toEqual(aspectRatioSpecs[ratio]);
      expect(spec.widthPx).toBeGreaterThan(0);
      expect(spec.heightPx).toBeGreaterThan(0);
      expect(spec.viewBoxHeight).toBeCloseTo(1000 / spec.numericRatio, 1);
    });
  }

  test('defaults to 16:9 when omitted and rejects unsupported aspect ratios', () => {
    expect(resolveAspectRatio(undefined)).toEqual(aspectRatioSpecs['16:9']);
    expect(() => setMaster('---\nslides:\n  formatVersion: 1\n---\n\n::slide{id="s1"}\n# Hi', 'aspectRatio', '9:16')).toThrow('Unknown aspectRatio');

    const bad = compileDeck('---\nslides:\n  formatVersion: 1\n  master:\n    aspectRatio: "1:1"\n---\n\n::slide{id="s1"}\n# Hi');
    expect(bad.deck).toBeNull();
    expect(bad.diagnostics.some(d => d.message.includes('Unknown aspectRatio'))).toBe(true);
  });
});
