import { describe, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

describe('persistent session annotations sidecar (.annotations.json)', () => {
  test('saves, isolates from deck listing, starts fresh until explicitly loaded, and deletes sidecar', async () => {
    const root = await mkdtemp(join(tmpdir(), 'slides-ann-'));
    try {
      const script = `
        import * as library from './src/library.ts';
        import * as session from './src/session.ts';
        const assert = (cond, msg) => { if (!cond) throw new Error(msg); };
        const source = ['---', 'slides:', '  formatVersion: 1', '---', '', '::slide{id="s1"}', '# Annotated'].join('\\n');
        const created = await library.createDeck('annotated-talk.mdx', source);
        const opened = await library.openDeck(created.id);
        const talk1 = await session.createTalk(created.id, opened.revision);
        assert(talk1.hasSavedMarks === false, 'expected no initial saved marks');
        session.event(talk1, {
          sequence: 0,
          action: 'stroke',
          stroke: { slideId: 's1', step: 0, tool: 'pen', color: '#e11d48', width: 4, points: [{ x: 0.2, y: 0.2 }, { x: 0.6, y: 0.5 }] },
        });
        await session.persistTalkMarks(talk1);
        assert(talk1.hasSavedMarks === true, 'expected saved marks flag');
        assert(await library.hasDeckAnnotations(created.id), 'expected sidecar on disk');
        const listed = await library.listDecks();
        assert(listed.length === 1 && listed[0].name === 'annotated-talk.mdx', 'sidecar must not pollute listDecks');
        session.endTalk(talk1, true);
        const talk2 = await session.createTalk(created.id, opened.revision);
        assert(talk2.marks.length === 0 && talk2.hasSavedMarks === true, 'fresh talk must start clean');
        await session.restoreTalkMarks(talk2);
        assert(talk2.marks.length === 1 && talk2.marks[0].color === '#e11d48', 'expected restored mark');
        await session.clearSavedTalkMarks(talk2);
        assert(talk2.hasSavedMarks === false && !(await library.hasDeckAnnotations(created.id)), 'expected cleared sidecar');
        session.endTalk(talk2, true);
      `;
      const proc = Bun.spawn([process.execPath, '-e', script], {
        cwd: process.cwd(),
        env: { ...process.env, SLIDES_LIBRARY: root },
        stdout: 'pipe',
        stderr: 'pipe',
      });
      const [exitCode, stderr] = await Promise.all([proc.exited, new Response(proc.stderr).text()]);
      if (exitCode !== 0) throw new Error(stderr || `Child exited with ${exitCode}`);
      expect(exitCode).toBe(0);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
