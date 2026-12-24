import { describe, expect, test } from 'bun:test';
import { compileDeck, referencedAssets } from '../src/deck';
import { buildMasterFontFaceCss, derivedFontFamily, effectiveRoleFontFamily } from '../src/font-family';
import { lintDeck } from '../src/lint';
import { parseAnyDeckAsset, parseAssetReference, parseFontAssetReference } from '../src/sample-image-reference';
import { setMaster } from '../src/source-edit';

describe('local woff2/woff/ttf font bundling and @font-face embedding', () => {
  test('separates image vs font asset references while sharing traversal guards', () => {
    expect(parseFontAssetReference('assets/fonts/Inter-Display.woff2')).toBe('fonts/Inter-Display.woff2');
    expect(parseFontAssetReference('assets/fonts/Mono.ttf')).toBe('fonts/Mono.ttf');
    expect(parseFontAssetReference('assets/sample-landscape.svg')).toBeNull();
    expect(parseAssetReference('assets/fonts/Inter-Display.woff2')).toBeNull();
    expect(parseAnyDeckAsset('assets/fonts/Inter-Display.woff2')).toEqual({
      rel: 'fonts/Inter-Display.woff2',
      mime: 'font/woff2',
      kind: 'font',
    });
    expect(parseFontAssetReference('assets/../escape.woff2')).toBeNull();
    expect(parseFontAssetReference('https://cdn.example.com/font.woff2')).toBeNull();
  });

  test('compiles font files, snapshots in referencedAssets, builds @font-face CSS, and lints missing files', async () => {
    let source = ['---', 'slides:', '  formatVersion: 1', '---', '', '::slide{id="s1"}', '# Typography'].join('\n');
    source = setMaster(source, 'headingFont', 'Space Grotesk');
    source = setMaster(source, 'headingFontFile', 'assets/fonts/SpaceGrotesk.woff2');
    source = setMaster(source, 'codeFontFile', 'assets/fonts/JetBrains_Mono.woff2');

    const compiled = compileDeck(source);
    expect(compiled.diagnostics).toEqual([]);
    expect(referencedAssets(compiled.deck!)).toEqual(['fonts/SpaceGrotesk.woff2', 'fonts/JetBrains_Mono.woff2']);

    expect(effectiveRoleFontFamily(compiled.deck!.master, 'heading')).toBe('Space Grotesk');
    expect(derivedFontFamily('fonts/JetBrains_Mono.woff2')).toBe('JetBrains Mono');
    expect(effectiveRoleFontFamily(compiled.deck!.master, 'code')).toBe('JetBrains Mono');

    const css = buildMasterFontFaceCss(compiled.deck!.master, rel => `data:font/woff2;base64,AAA_${rel}`);
    expect(css).toContain('font-family: "Space Grotesk"');
    expect(css).toContain('format("woff2")');
    expect(css).toContain('font-family: "JetBrains Mono"');

    const lintResult = await lintDeck(source, {
      checkAsset: async rel => (rel.includes('SpaceGrotesk') ? 'ok' : 'missing'),
    });
    expect(lintResult.diagnostics.some(d => d.code === 'ASSET_MISSING' && d.message.includes('JetBrains_Mono.woff2'))).toBe(true);
  });
});
