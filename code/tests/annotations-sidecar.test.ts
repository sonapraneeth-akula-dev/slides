import { describe, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

describe('persistent session annotations sidecar (.annotations.json)', () => {
  test('saves, isolates from deck listing, starts fresh until explicitly loaded, and deletes sidecar', async () => {
    const root = await mkdtemp(join(tmpdir(), 'slides-ann-'));
    const previousEnv = process.env.SLIDES_LIBRARY;
    process.env.SLIDES_LIBRARY = root;
    try {
      const library = await import(`../src/library.ts?ann=${Date.now()}`);
      const session = await import(`../src/session.ts?ann=${Date.now()}`);

      const source = ['---', 'slides:', '  formatVersion: 1', '---', '', '::slide{id="s1"}', '# Annotated'].join('\n');
      const created = await library.createDeck('annotated-talk.mdx', source);
      const opened = await library.openDeck(created.id);

      const talk1 = await session.createTalk(created.id, opened.revision);
      expect(talk1.hasSavedMarks).toBe(false);

      session.event(talk1, {
        sequence: 0,
        action: 'stroke',
        stroke: {
          slideId: 's1',
          step: 0,
          tool: 'pen',
          color: '#e11d48',
          width: 4,
          points: [{ x: 0.2, y: 0.2 }, { x: 0.6, y: 0.5 }],
        },
      });
      await session.persistTalkMarks(talk1);
      expect(talk1.hasSavedMarks).toBe(true);
      expect(await library.hasDeckAnnotations(created.id)).toBe(true);

      // .annotations.json must not pollute listDecks()
      const listed = await library.listDecks();
      expect(listed.map((d: { name: string }) => d.name)).toEqual(['annotated-talk.mdx']);

      session.endTalk(talk1, true);

      // Fresh session starts clean (FR-062) while advertising saved sidecar
      const talk2 = await session.createTalk(created.id, opened.revision);
      expect(talk2.marks).toEqual([]);
      expect(talk2.hasSavedMarks).toBe(true);

      await session.restoreTalkMarks(talk2);
      expect(talk2.marks).toHaveLength(1);
      expect(talk2.marks[0]?.color).toBe('#e11d48');

      await session.clearSavedTalkMarks(talk2);
      expect(talk2.hasSavedMarks).toBe(false);
      expect(await library.hasDeckAnnotations(created.id)).toBe(false);
      session.endTalk(talk2, true);
    } finally {
      if (previousEnv === undefined) delete process.env.SLIDES_LIBRARY;
      else process.env.SLIDES_LIBRARY = previousEnv;
      await rm(root, { recursive: true, force: true });
    }
  });
});
