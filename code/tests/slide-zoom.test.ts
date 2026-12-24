import { describe, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { audienceProjection } from '../src/deck';
import { lintDeck } from '../src/lint';
import { publicSnapshot } from '../src/presentation-model';
import { extractZoomDirectives, resolveZoomTargetSlide } from '../src/slide-zoom';

describe('Interactive <SlideZoom> & <SectionZoom> Cards (B-14)', () => {
  test('extracts zoom directives, resolves slide/section targets, and projects target slides to audience snapshots', async () => {
    const source = [
      '::slide{id="summary"}',
      '# Executive Summary',
      '<Cards columns="2">',
      '<SlideZoom to="deep-dive" title="Deep Dive" tone="blue" />',
      '<SectionZoom section="Operations" tone="teal" />',
      '</Cards>',
      '',
      '::slide{id="deep-dive"}',
      '# Storage Engine',
      '',
      '::slide{id="ops-lead" section="Operations"}',
      '# On-Call Runbook',
    ].join('\n');

    const directives = extractZoomDirectives(source);
    expect(directives).toHaveLength(2);
    expect(directives[0]).toMatchObject({ kind: 'slide', target: 'deep-dive', title: 'Deep Dive', tone: 'blue' });
    expect(directives[1]).toMatchObject({ kind: 'section', target: 'Operations', tone: 'teal' });

    const linted = await lintDeck(source);
    expect(linted.diagnostics).toEqual([]);
    const deck = linted.compilation.deck!;
    expect(resolveZoomTargetSlide(deck.slides, 'section', 'operations')?.id).toBe('ops-lead');

    const projected = audienceProjection(deck, 'summary', 0);
    expect(projected.zoomSlides?.map(s => s.id)).toEqual(['deep-dive', 'ops-lead']);

    const snap = publicSnapshot({
      schemaVersion: 1,
      sessionId: 'sess-1',
      sequence: 1,
      slideId: 'summary',
      step: 0,
      stage: projected,
      overlay: { marks: [], blackout: false, canvas: false },
    });
    expect(snap.stage.slides.map(s => s.id)).toEqual(['summary', 'deep-dive', 'ops-lead']);

    const bad = await lintDeck('::slide{id="s1"}\n<SlideZoom to="missing" />\n<SectionZoom section="Nope" />\n');
    expect(bad.diagnostics.filter(d => d.code === 'SLIDE_ZOOM_UNKNOWN')).toHaveLength(2);
  });

  test('supports Return-to-Zoom via Parent action after jumping to a top-level target slide', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'slides-zoom-return-'));
    try {
      const script = `
        import { createDeck } from './src/library';
        import { createTalk, endTalk, event } from './src/session';

        const created = await createDeck('zoom.mdx', [
          '::slide{id="summary"}',
          '# Summary',
          '<SlideZoom to="target" />',
          '::slide{id="target"}',
          '# Target Branch',
        ].join('\\n'));

        const talk = await createTalk(created.id, created.revision);
        event(talk, { action: 'jump', slideId: 'target', sequence: talk.sequence });
        const afterJump = { slideId: talk.slideId, returnSlideId: talk.returnSlideId };
        event(talk, { action: 'parent', sequence: talk.sequence });
        const afterReturn = { slideId: talk.slideId, returnSlideId: talk.returnSlideId };
        endTalk(talk, true);
        console.log(JSON.stringify({ afterJump, afterReturn }));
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
        afterJump: { slideId: string; returnSlideId: string | null };
        afterReturn: { slideId: string; returnSlideId: string | null };
      };
      expect(out.afterJump).toEqual({ slideId: 'target', returnSlideId: 'summary' });
      expect(out.afterReturn).toEqual({ slideId: 'summary', returnSlideId: null });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
