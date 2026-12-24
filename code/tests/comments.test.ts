import { describe, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { appendSlideComment, toggleSlideCommentResolved } from '../src/comments';
import { audienceProjection, compileDeck } from '../src/deck';
import { renderDeck } from '../src/presentation-model';

describe('Slide Review Comments & Live Comment Pins (B-16)', () => {
  test('parses :::comment blocks, appends/resolves in source, and strips comments from audience & default renderDeck', () => {
    const initial = [
      '::slide{id="arch"}',
      '# Architecture',
      '',
      ':::comment{author="Reviewer"}',
      'PRIVATE REVIEW FEEDBACK DO NOT LEAK',
      ':::',
      '',
      '::slide{id="next"}',
      '# Next',
    ].join('\n');

    const compiled = compileDeck(initial);
    expect(compiled.diagnostics).toEqual([]);
    expect(compiled.deck?.slides[0]?.comments).toEqual([
      { author: 'Reviewer', text: 'PRIVATE REVIEW FEEDBACK DO NOT LEAK' },
    ]);

    // Stripped by default in export/public rendering
    const publicDeck = renderDeck(compiled.deck!);
    expect(publicDeck.slides[0]?.comments).toBeUndefined();
    expect(JSON.stringify(audienceProjection(compiled.deck!, 'arch', 0))).not.toContain('PRIVATE REVIEW FEEDBACK');

    // Included for owner editor/presenter when includeComments = true
    const ownerDeck = renderDeck(compiled.deck!, undefined, true);
    expect(ownerDeck.slides[0]?.comments).toHaveLength(1);

    const withSecond = appendSlideComment(initial, 'arch', 'Follow up on caching', 'Lead');
    const resolvedFirst = toggleSlideCommentResolved(withSecond, 'arch', 0);
    const recompiled = compileDeck(resolvedFirst);
    expect(recompiled.diagnostics).toEqual([]);
    expect(recompiled.deck?.slides[0]?.comments).toEqual([
      { author: 'Reviewer', resolved: true, text: 'PRIVATE REVIEW FEEDBACK DO NOT LEAK' },
      { author: 'Lead', text: 'Follow up on caching' },
    ]);
  });

  test('pins and deletes private live parking-lot notes during presentation without exposing to publicState', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'slides-comments-'));
    try {
      const script = `
        import { createDeck } from './src/library';
        import { createTalk, endTalk, event, privateState, publicState } from './src/session';

        const created = await createDeck('pins.mdx', '::slide{id="s1"}\\n# Q&A\\n');
        const talk = await createTalk(created.id, created.revision);
        event(talk, { action: 'comment', text: 'PRIVATE PARKING LOT ITEM', sequence: talk.sequence });
        const pubJson = JSON.stringify(publicState(talk));
        const priv = privateState(talk);
        const pinId = priv.parkingLot[0]?.id;
        event(talk, { action: 'delete-comment', commentId: pinId, sequence: talk.sequence });
        const afterDeleteCount = privateState(talk).parkingLot.length;
        endTalk(talk, true);

        console.log(JSON.stringify({
          leakedToPublic: pubJson.includes('PRIVATE PARKING LOT'),
          pinnedText: priv.parkingLot[0]?.text,
          afterDeleteCount,
        }));
      `;
      const proc = Bun.spawn([process.execPath, '-e', script], {
        cwd: join(import.meta.dir, '..'),
        env: { ...process.env, SLIDES_LIBRARY: dir },
        stdout: 'pipe',
        stderr: 'pipe',
      });
      const [stdout, stderr, code] = await Promise.all([
        new Response(proc.stdout).text(),
        new Response(proc.stderr).text(),
        proc.exited,
      ]);
      expect(code, stderr).toBe(0);
      const out = JSON.parse(stdout.trim()) as {
        leakedToPublic: boolean;
        pinnedText: string;
        afterDeleteCount: number;
      };
      expect(out.leakedToPublic).toBe(false);
      expect(out.pinnedText).toBe('PRIVATE PARKING LOT ITEM');
      expect(out.afterDeleteCount).toBe(0);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
