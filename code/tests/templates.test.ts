import { describe, expect, test } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compileDeck } from '../src/deck';
import { listTemplates, resolveStarterContent } from '../src/library';
import { lintDeck } from '../src/lint';
import { masterSamples } from '../src/master-samples';
import { insertSampleSlide } from '../src/source-edit';
import { builtInTemplateIds, renderStarterTemplate } from '../src/templates';

describe('starter deck templates and 1-click sample slide insertion', () => {
  for (const templateId of builtInTemplateIds) {
    test(`built-in template "${templateId}" compiles and lints cleanly`, async () => {
      const content = renderStarterTemplate(templateId, 'Quarterly Architecture');
      const result = await lintDeck(content);
      expect(result.compilation.deck?.title).toBe('Quarterly Architecture');
      expect(result.diagnostics).toEqual([]);
    });
  }

  test('discovers custom .mdx templates, injects requested title, and rejects traversal', async () => {
    const tempDir = await mkdtemp(join(tmpdir(), 'slides-tpl-'));
    try {
      await writeFile(join(tempDir, 'team-review.mdx'), [
        '---',
        'slides:',
        '  formatVersion: 1',
        '  title: "Placeholder"',
        '---',
        '',
        '::slide{id="s1"}',
        '# Team Review',
      ].join('\n'));

      const listed = await listTemplates(tempDir);
      expect(listed.some(item => item.id === 'custom:team-review.mdx')).toBe(true);

      const resolved = await resolveStarterContent('custom:team-review.mdx', 'Sprint 42 Review', tempDir);
      const compiled = compileDeck(resolved);
      expect(compiled.diagnostics).toEqual([]);
      expect(compiled.deck?.title).toBe('Sprint 42 Review');

      let failed = false;
      try {
        await resolveStarterContent('custom:../escape.mdx', 'Bad', tempDir);
      } catch {
        failed = true;
      }
      expect(failed).toBe(true);
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  test('inserts every master gallery sample into a deck as a valid slide', () => {
    let deckSource = renderStarterTemplate('blank', 'Sample Insertion Deck');
    for (const sample of masterSamples) {
      const inserted = insertSampleSlide(deckSource, sample.slide);
      deckSource = inserted.text;
    }
    const compiled = compileDeck(deckSource);
    expect(compiled.diagnostics).toEqual([]);
    expect(compiled.deck?.slides).toHaveLength(1 + masterSamples.length);
  });
});
