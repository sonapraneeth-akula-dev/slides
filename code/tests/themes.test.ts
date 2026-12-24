import { describe, expect, test } from 'bun:test';
import { compileDeck } from '../src/deck';
import { isDarkTheme, themeNames, themePresets } from '../src/slide-options';
import { setSlideTheme, setTheme } from '../src/source-edit';

function relativeLuminance(hex: string): number {
  const raw = hex.replace('#', '');
  const channels = [0, 2, 4].map(offset => {
    const srgb = Number.parseInt(raw.slice(offset, offset + 2), 16) / 255;
    return srgb <= 0.03928 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrastRatio(hexA: string, hexB: string): number {
  const lumA = relativeLuminance(hexA);
  const lumB = relativeLuminance(hexB);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

describe('14-theme catalog, source editing, and WCAG AA contrast', () => {
  test('provides 14 distinct themes balanced across 7 light and 7 dark palettes', () => {
    expect(themeNames).toHaveLength(14);
    expect(new Set(themeNames).size).toBe(14);
    const darkCount = themeNames.filter(name => isDarkTheme(name)).length;
    expect(darkCount).toBe(7);
  });

  for (const name of themeNames) {
    test(`theme "${name}" compiles in master and slide overrides and meets WCAG AA text contrast`, () => {
      const palette = themePresets[name];
      expect(contrastRatio(palette.surface, palette.text)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(palette.surface, palette.muted)).toBeGreaterThanOrEqual(4.5);

      const base = ['---', 'slides:', '  formatVersion: 1', '---', '', '::slide{id="s1"}', '# Slide'].join('\n');
      const withMaster = setTheme(base, name);
      const withOverride = setSlideTheme(withMaster, 's1', name);
      const compiled = compileDeck(withOverride);
      expect(compiled.diagnostics).toEqual([]);
      expect(compiled.deck?.master.theme).toBe(name);
      expect(compiled.deck?.slides[0]?.theme).toBe(name);
    });
  }
});
