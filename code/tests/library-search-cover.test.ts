import { describe, expect, test } from 'bun:test';
import { filterAndSortLibrary, type FilterableLibraryEntry } from '../src/library-filter';

describe('library search filter, sort modes, and static cover safety', () => {
  const sampleEntries: readonly FilterableLibraryEntry[] = [
    {
      id: 'b',
      name: 'beta-ops.mdx',
      deckTitle: 'Zero Downtime Rollouts',
      updatedAt: 200,
      docMeta: { author: 'Bob', tags: ['sre', 'k8s'], description: 'Canary pipeline' },
    },
    {
      id: 'a',
      name: 'alpha-arch.mdx',
      deckTitle: 'Compiler Internals',
      updatedAt: 500,
      docMeta: { author: 'Alice', tags: ['ast', 'bun'], description: 'Bytecode & AOT' },
    },
    {
      id: 'c',
      name: 'gamma-notes.mdx',
      deckTitle: ' Incident Review',
      updatedAt: 350,
    },
  ];

  const filterCases: ReadonlyArray<{ query: string; expectedIds: string[] }> = [
    { query: '', expectedIds: ['a', 'b', 'c'] },
    { query: 'compiler', expectedIds: ['a'] },
    { query: 'ALICE', expectedIds: ['a'] },
    { query: 'k8s', expectedIds: ['b'] },
    { query: 'canary', expectedIds: ['b'] },
    { query: 'gamma', expectedIds: ['c'] },
    { query: 'nonexistent', expectedIds: [] },
  ];

  for (const { query, expectedIds } of filterCases) {
    test(`filters query "${query}" -> [${expectedIds.join(', ')}]`, () => {
      expect(filterAndSortLibrary(sampleEntries, query, 'name').map(e => e.id)).toEqual(expectedIds);
    });
  }

  test('sorts by name, title, and recent modification timestamp', () => {
    expect(filterAndSortLibrary(sampleEntries, '', 'name').map(e => e.id)).toEqual(['a', 'b', 'c']);
    expect(filterAndSortLibrary(sampleEntries, '', 'recent').map(e => e.id)).toEqual(['a', 'c', 'b']);
    expect(filterAndSortLibrary(sampleEntries, '', 'title').map(e => e.id)).toEqual(['c', 'a', 'b']);
  });
});
