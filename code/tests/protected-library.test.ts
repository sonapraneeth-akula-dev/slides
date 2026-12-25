import { describe, expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { MemoryFs } from '../src/memory-fs';
import { createDeck, listDecks, openDeck, removeDeck, resetCatalogForRestore } from '../src/library';
import { newLibraryContext, protectedRoots, runInProfile } from '../src/profile-fs';

function fakeStore() {
  const files = new Map<string, Uint8Array<ArrayBuffer>>();
  return {
    files,
    store: {
      list: () => [...files.keys()],
      read: (name: string) => files.get(name) ?? null,
      write: (name: string, data: Uint8Array) => void files.set(name, new Uint8Array(data) as Uint8Array<ArrayBuffer>),
      remove: (name: string) => void files.delete(name),
    },
  };
}

const source = '---\nslides:\n  formatVersion: 1\n  title: Secret plan\n  master:\n    theme: paper\n---\n::slide{id="root"}\n# Secret plan\n';

function protectedContext(store: ReturnType<typeof fakeStore>['store'], id: string) {
  const roots = protectedRoots(id);
  const memory = new MemoryFs(store, roots.libraryRoot);
  return { roots, memory, context: newLibraryContext(id, true, memory.asFs(), roots) };
}

describe('protected profile library', () => {
  test('keeps decks in the profile store, never on the real disk, and reloads them', async () => {
    const { store, files } = fakeStore();
    const first = protectedContext(store, 'p-one');
    const created = await runInProfile(first.context, () => createDeck('Plan.mdx', source));
    expect([...files.keys()]).toContain('presentations/Plan.mdx');
    expect(Buffer.from(files.get('presentations/Plan.mdx')!).toString()).toBe(source);
    expect(existsSync(first.roots.libraryRoot)).toBe(false);

    const second = protectedContext(store, 'p-one');
    const listed = await runInProfile(second.context, () => listDecks());
    expect(listed.map(deck => deck.name)).toEqual(['Plan.mdx']);
    expect((await runInProfile(second.context, () => openDeck(created.id))).text).toBe(source);
    // The index holds no machine paths, so a backup restores on any computer.
    expect(Buffer.from(files.get('.slides-library.json')!).toString()).not.toContain(first.roots.libraryRoot);
  });

  test('reports the same errors as the real disk', async () => {
    const { store } = fakeStore();
    const { context } = protectedContext(store, 'p-two');
    await runInProfile(context, () => createDeck('Plan.mdx', source));
    await expect(runInProfile(context, () => createDeck('Plan.mdx', source))).rejects.toMatchObject({ code: 'EEXIST' });
    await expect(runInProfile(context, () => openDeck('bm9wZS5tZA'))).rejects.toMatchObject({ status: 404 });
  });

  test('does not see other profiles or outside paths', async () => {
    const one = fakeStore();
    const two = fakeStore();
    const a = protectedContext(one.store, 'p-a');
    const b = protectedContext(two.store, 'p-b');
    await runInProfile(a.context, () => createDeck('Plan.mdx', source));
    expect(await runInProfile(b.context, () => listDecks())).toEqual([]);
    await expect(a.memory.asFs().readFile(b.roots.libraryRoot)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  test('after a restore, removed decks return and decks made since the backup leave the list', async () => {
    const { store, files } = fakeStore();
    const before = protectedContext(store, 'p-restore');
    const kept = await runInProfile(before.context, () => createDeck('Kept.mdx', source));
    await runInProfile(before.context, () => removeDeck(kept.id));
    await runInProfile(before.context, () => createDeck('Newer.mdx', source));
    files.delete('presentations/Newer.mdx');

    const { context } = protectedContext(store, 'p-restore');
    await runInProfile(context, () => resetCatalogForRestore());
    const names = (await runInProfile(context, () => listDecks())).map(deck => [deck.name, deck.missing]);
    expect(names).toEqual([['Kept.mdx', false]]);
  });

  test('refuses writes once the profile is closed', async () => {
    const { store } = fakeStore();
    const { context, memory } = protectedContext(store, 'p-three');
    memory.close();
    await expect(runInProfile(context, () => createDeck('Plan.mdx', source))).rejects.toThrow('locked');
  });
});
