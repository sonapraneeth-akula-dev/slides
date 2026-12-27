import { describe, expect, test } from 'bun:test';
import handoutLayouts from '../src/data/handout-layouts.json';
import masterSamplesJson from '../src/data/master-samples.json';
import slideOptions from '../src/data/slide-options.json';
import templatesJson from '../src/data/templates.json';
import { pdfLayouts, resolvePdfLayout } from '../src/handouts';
import { masterSamples } from '../src/master-samples';
import { aspectRatioSpecs, isDarkTheme, layouts, themeNames, themePresets } from '../src/slide-options';
import { builtInTemplates, renderStarterTemplate, type BuiltInTemplateId } from '../src/templates';

describe('JSON catalogs', () => {
  test('every template renders with title placeholders filled', () => {
    expect(builtInTemplates.map((t) => t.id)).toEqual(Object.keys(templatesJson));
    for (const { id } of builtInTemplates) {
      const out = renderStarterTemplate(id as BuiltInTemplateId, 'My "Deck"');
      expect(out).toContain('title: "My \\"Deck\\""');
      expect(out).not.toContain('{{');
    }
  });

  test('themes derive from JSON with complete palettes', () => {
    expect(themeNames).toHaveLength(Object.keys(slideOptions.themes).length);
    for (const name of themeNames) {
      expect(Object.keys(themePresets[name]).sort()).toEqual(['accent', 'muted', 'surface', 'text']);
      expect(isDarkTheme(name)).toBe('dark' in slideOptions.themes[name]);
    }
    for (const spec of Object.values(aspectRatioSpecs)) expect(spec.widthPx).toBeGreaterThan(spec.heightPx);
  });

  test('master samples use known layouts and resolved image references', () => {
    expect(masterSamples).toHaveLength(masterSamplesJson.length);
    for (const { slide } of masterSamples) {
      expect(layouts).toContain(slide.layout);
      expect(JSON.stringify(slide)).not.toContain('{{');
    }
  });

  test('handout layouts fall back to slide size when page size is null', () => {
    expect(pdfLayouts).toEqual(Object.keys(handoutLayouts) as typeof pdfLayouts);
    const spec = aspectRatioSpecs['4:3'];
    expect(resolvePdfLayout('slides', spec)).toMatchObject({ pageWidthPx: spec.widthPx, pageHeightPx: spec.heightPx });
    expect(resolvePdfLayout('handout-4', spec)).toMatchObject({ columns: 2, rows: 2 });
  });
});
