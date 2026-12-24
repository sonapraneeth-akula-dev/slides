import { describe, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  DEFAULT_MAGNIFIER_VIEWPORT,
  magnifierTransformCss,
  panMagnifier,
  parseMagnifierViewport,
  stepMagnifierZoom,
} from '../src/magnifier';

describe('Live Slide Show Magnifier / Pan-Zoom (B-05)', () => {
  test('validates, steps, pans, and computes bounded CSS transforms without margin overflow', () => {
    expect(parseMagnifierViewport(null)).toEqual(DEFAULT_MAGNIFIER_VIEWPORT);
    expect(parseMagnifierViewport({ zoom: 2.5, panX: 0.25, panY: 0.75 })).toEqual({ zoom: 2.5, panX: 0.25, panY: 0.75 });
    expect(parseMagnifierViewport({ zoom: 5, panX: 0.5, panY: 0.5 })).toBeNull();
    expect(parseMagnifierViewport({ zoom: 2, panX: -0.1, panY: 0.5 })).toBeNull();

    const zoomed = stepMagnifierZoom(DEFAULT_MAGNIFIER_VIEWPORT, 1, { x: 1, y: 0 });
    expect(zoomed.zoom).toBe(2);
    expect(zoomed.panX).toBeGreaterThan(0.5);
    expect(zoomed.panY).toBeLessThan(0.5);

    const panned = panMagnifier({ zoom: 2, panX: 0.5, panY: 0.5 }, 0.8, -0.8);
    expect(panned).toEqual({ zoom: 2, panX: 1, panY: 0 });

    expect(magnifierTransformCss(DEFAULT_MAGNIFIER_VIEWPORT)).toBe('');
    expect(magnifierTransformCss({ zoom: 2, panX: 0, panY: 0 })).toBe('translate(0.00%, 0.00%) scale(2.000)');
    expect(magnifierTransformCss({ zoom: 2, panX: 0.5, panY: 0.5 })).toBe('translate(-50.00%, -50.00%) scale(2.000)');
    expect(magnifierTransformCss({ zoom: 2, panX: 1, panY: 1 })).toBe('translate(-100.00%, -100.00%) scale(2.000)');
  });

  test('broadcasts viewport over SSE and resets automatically on slide advance', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'slides-magnifier-'));
    try {
      const script = `
        import { createDeck } from './src/library';
        import { createTalk, endTalk, event, publicState, setViewport } from './src/session';

        const created = await createDeck('mag.mdx', [
          '::slide{id="s1"}',
          '# Architecture',
          '::slide{id="s2"}',
          '# Next Slide',
        ].join('\\n'));
        const talk = await createTalk(created.id, created.revision);
        const received: unknown[] = [];
        talk.localClients.add({
          assetBase: '/api/public/test',
          client: {
            send(eventName, payload) { received.push({ eventName, payload }); },
            close() {},
          },
        });

        setViewport(talk, { zoom: 2.5, panX: 0.3, panY: 0.7 });
        const afterZoom = publicState(talk).overlay.viewport;

        let badStatus = 0;
        try { setViewport(talk, { zoom: 99, panX: 0, panY: 0 }); }
        catch (err) { badStatus = (err as { status?: number }).status ?? 500; }

        event(talk, { action: 'next', sequence: talk.sequence });
        const afterNext = publicState(talk).overlay.viewport;
        endTalk(talk, true);

        console.log(JSON.stringify({ receivedCount: received.length, firstEvent: received[0], afterZoom, badStatus, afterNext }));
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
        receivedCount: number;
        firstEvent: { eventName: string; payload: { viewport: { zoom: number; panX: number; panY: number } } };
        afterZoom: { zoom: number; panX: number; panY: number };
        badStatus: number;
        afterNext: null;
      };
      expect(out.firstEvent).toEqual({
        eventName: 'viewport',
        payload: { viewport: { zoom: 2.5, panX: 0.3, panY: 0.7 } },
      });
      expect(out.afterZoom).toEqual({ zoom: 2.5, panX: 0.3, panY: 0.7 });
      expect(out.badStatus).toBe(400);
      expect(out.afterNext).toBeNull();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
