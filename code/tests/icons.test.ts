import { describe, expect, test } from 'bun:test';
import { compileDeck } from '../src/deck';
import { iconNames, isValidIconName, renderIconHtml } from '../src/icons';
import { lintDeck } from '../src/lint';

describe('Bundled Offline SVG <Icon> Component (B-11)', () => {
  test('bundles offline vector icons with tone, size, and accessible labels', () => {
    expect(iconNames.length).toBeGreaterThanOrEqual(24);
    for (const name of ['cpu', 'shield', 'database', 'server', 'rocket', 'lock']) {
      expect(isValidIconName(name)).toBe(true);
      const html = renderIconHtml({ name, tone: 'teal', size: 'lg', label: `${name} symbol` });
      expect(html).toContain(`data-icon="${name}"`);
      expect(html).toContain('data-tone="teal"');
      expect(html).toContain('data-size="lg"');
      expect(html).toContain(`aria-label="${name} symbol"`);
      expect(html).toContain('<svg viewBox="0 0 24 24"');
    }
    expect(renderIconHtml({ name: 'cpu' })).toContain('aria-hidden="true"');
    expect(renderIconHtml({ name: 'nonexistent-3d-glb' })).toContain('ui-icon-unknown');
  });

  test('accepts <Icon /> and <Card icon="..." /> in compiler and warns on unknown icons in lint', async () => {
    const valid = await lintDeck([
      '::slide{id="icons"}',
      '# <Icon name="shield" tone="teal" /> Security Architecture',
      '',
      '<Cards columns="2">',
      '<Card icon="cpu" title="Compute" tone="blue">',
      'Fast local execution.',
      '</Card>',
      '<Card icon="lock" title="Privacy" tone="green">',
      'Zero external requests.',
      '</Card>',
      '</Cards>',
    ].join('\n'));
    expect(valid.compilation.diagnostics).toEqual([]);
    expect(valid.diagnostics).toEqual([]);

    const compiled = compileDeck('::slide{id="s1"}\n<Icon name="rocket" />\n');
    expect(compiled.diagnostics).toEqual([]);

    const unknown = await lintDeck('::slide{id="s1"}\n<Icon name="missing-glyph" />\n<Card icon="bad-icon" title="X">\nBody\n</Card>\n');
    expect(unknown.diagnostics.filter(d => d.code === 'ICON_UNKNOWN')).toHaveLength(2);
  });
});
