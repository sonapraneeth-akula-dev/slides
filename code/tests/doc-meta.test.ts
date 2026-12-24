import { describe, expect, test } from 'bun:test';
import { compileDeck } from '../src/deck';
import { setDocumentMeta } from '../src/source-edit';

describe('document frontmatter metadata', () => {
  test('compiles author, date (quoted and YAML date), description, and tags', () => {
    const source = [
      '---',
      'slides:',
      '  formatVersion: 1',
      '  title: Systems Review',
      '  author: Alice Chen',
      '  date: 2026-12-24',
      '  description: Quarterly architecture & latency walkthrough',
      '  tags: [architecture, latency, bun]',
      '---',
      '',
      '::slide{id="s1"}',
      '# Hello',
    ].join('\n');

    const result = compileDeck(source);
    expect(result.diagnostics).toEqual([]);
    expect(result.deck?.docMeta).toEqual({
      author: 'Alice Chen',
      date: '2026-12-24',
      description: 'Quarterly architecture & latency walkthrough',
      tags: ['architecture', 'latency', 'bun'],
    });
  });

  const invalidCases: ReadonlyArray<{ label: string; yamlLine: string; errorPart: string }> = [
    { label: 'non-string author', yamlLine: '  author: 42', errorPart: 'slides.author' },
    { label: 'overlong date', yamlLine: `  date: "${'x'.repeat(45)}"`, errorPart: 'slides.date' },
    { label: 'overlong description', yamlLine: `  description: "${'x'.repeat(305)}"`, errorPart: 'slides.description' },
    { label: 'too many tags', yamlLine: `  tags: [${Array.from({ length: 13 }, (_, i) => `"t${i}"`).join(', ')}]`, errorPart: 'slides.tags' },
    { label: 'empty tag entry', yamlLine: '  tags: ["ok", "   "]', errorPart: 'slides.tags' },
  ];

  for (const { label, yamlLine, errorPart } of invalidCases) {
    test(`rejects ${label}`, () => {
      const source = ['---', 'slides:', '  formatVersion: 1', yamlLine, '---', '', '::slide{id="s1"}', '# Hi'].join('\n');
      const result = compileDeck(source);
      expect(result.deck).toBeNull();
      expect(result.diagnostics.some(d => d.message.includes(errorPart))).toBe(true);
    });
  }

  test('setDocumentMeta inserts, updates, clears, and preserves CRLF newlines', () => {
    const base = ['---', 'slides:', '  formatVersion: 1', '  title: "Demo"', '---', '', '::slide{id="s1"}', '# One'].join('\r\n');
    let next = setDocumentMeta(base, 'author', 'Ada Lovelace');
    next = setDocumentMeta(next, 'date', '2026-12-24');
    next = setDocumentMeta(next, 'description', 'Analytical Engine');
    next = setDocumentMeta(next, 'tags', 'math, computing');
    expect(next.includes('\r\n')).toBe(true);

    const compiled = compileDeck(next);
    expect(compiled.diagnostics).toEqual([]);
    expect(compiled.deck?.docMeta).toEqual({
      author: 'Ada Lovelace',
      date: '2026-12-24',
      description: 'Analytical Engine',
      tags: ['math', 'computing'],
    });

    const cleared = setDocumentMeta(setDocumentMeta(next, 'tags', ''), 'author', undefined);
    const recompiled = compileDeck(cleared);
    expect(recompiled.deck?.docMeta).toEqual({
      date: '2026-12-24',
      description: 'Analytical Engine',
    });
  });
});
