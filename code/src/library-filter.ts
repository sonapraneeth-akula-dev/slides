import type { DocumentMeta } from './slide-options';

export type LibrarySort = 'name' | 'title' | 'recent';

export interface FilterableLibraryEntry {
  readonly id: string;
  readonly name: string;
  readonly title?: string;
  readonly deckTitle?: string;
  readonly updatedAt?: number;
  readonly docMeta?: DocumentMeta;
}

export function filterAndSortLibrary<T extends FilterableLibraryEntry>(
  entries: readonly T[],
  rawQuery: string,
  sort: LibrarySort = 'name',
): T[] {
  const needle = rawQuery.trim().toLowerCase();
  const filtered = needle
    ? entries.filter(entry => {
      const haystacks = [
        entry.name,
        entry.title ?? '',
        entry.deckTitle ?? '',
        entry.docMeta?.author ?? '',
        entry.docMeta?.description ?? '',
        ...(entry.docMeta?.tags ?? []),
      ];
      return haystacks.some(field => field.toLowerCase().includes(needle));
    })
    : [...entries];

  return filtered.toSorted((a, b) => {
    if (sort === 'recent') {
      const diff = (b.updatedAt ?? 0) - (a.updatedAt ?? 0);
      if (diff !== 0) return diff;
    } else if (sort === 'title') {
      const titleA = a.deckTitle || a.title || a.name;
      const titleB = b.deckTitle || b.title || b.name;
      const cmp = titleA.localeCompare(titleB, undefined, { sensitivity: 'base' });
      if (cmp !== 0) return cmp;
    }
    return a.name.localeCompare(b.name);
  });
}
