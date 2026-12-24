import { describe, expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compileDeck, referencedAssets } from '../src/deck';
import { lintDeck } from '../src/lint';
import { assetResponse, parseByteRange } from '../src/sample-image';
import { parseVideoAssetReference } from '../src/sample-image-reference';

describe('Scoped Local Video Component & Range Streaming (B-20)', () => {
  test('validates relative .mp4/.webm video and poster references and enforces lint permissions', async () => {
    expect(parseVideoAssetReference('assets/demo.mp4')).toBe('demo.mp4');
    expect(parseVideoAssetReference('assets/clips/walkthrough.webm')).toBe('clips/walkthrough.webm');
    expect(parseVideoAssetReference('https://example.com/demo.mp4')).toBeNull();
    expect(parseVideoAssetReference('assets/../escape.mp4')).toBeNull();
    expect(parseVideoAssetReference('assets/movie.avi')).toBeNull();

    const compiled = compileDeck(
      '::slide{id="s1"}\n# Video Demo\n<Video src="assets/demo.webm" poster="assets/poster.svg" title="Walkthrough" loop="true" />\n',
    );
    expect(compiled.diagnostics).toEqual([]);
    expect(referencedAssets(compiled.deck!)).toEqual(['demo.webm', 'poster.svg']);

    const disallowed = await lintDeck('::slide{id="s1"}\n<Video src="https://evil.example.com/v.mp4" />\n');
    expect(disallowed.diagnostics.some(d => d.code === 'ASSET_DISALLOWED' && d.permissionBlocked)).toBe(true);

    const missingPoster = await lintDeck(
      '::slide{id="s1"}\n<Video src="assets/demo.mp4" poster="assets/missing.png" />\n',
      { checkAsset: async rel => (rel === 'demo.mp4' ? 'ok' : 'missing') },
    );
    expect(missingPoster.diagnostics.map(d => d.code)).toContain('ASSET_MISSING');
  });

  test('serves HTTP 206 Partial Content byte ranges and 416 for unsatisfiable ranges', async () => {
    expect(parseByteRange('bytes=0-3', 10)).toEqual({ start: 0, end: 3 });
    expect(parseByteRange('bytes=6-', 10)).toEqual({ start: 6, end: 9 });
    expect(parseByteRange('bytes=-4', 10)).toEqual({ start: 6, end: 9 });
    expect(parseByteRange('bytes=10-12', 10)).toBe('unsatisfiable');

    const payload = new Uint8Array([10, 20, 30, 40, 50, 60, 70, 80]);
    const fullRes = assetResponse({ bytes: payload, mime: 'video/webm' }, 'GET');
    expect(fullRes.status).toBe(200);
    expect(fullRes.headers.get('Accept-Ranges')).toBe('bytes');
    expect(fullRes.headers.get('Content-Length')).toBe('8');

    const rangeRes = assetResponse({ bytes: payload, mime: 'video/webm' }, 'GET', 'bytes=2-5');
    expect(rangeRes.status).toBe(206);
    expect(rangeRes.headers.get('Content-Range')).toBe('bytes 2-5/8');
    expect(rangeRes.headers.get('Content-Length')).toBe('4');
    expect(new Uint8Array(await rangeRes.arrayBuffer())).toEqual(new Uint8Array([30, 40, 50, 60]));

    const badRes = assetResponse({ bytes: payload, mime: 'video/webm' }, 'GET', 'bytes=99-120');
    expect(badRes.status).toBe(416);
    expect(badRes.headers.get('Content-Range')).toBe('bytes */8');
  });

  test('streams talk video ranges and embeds video + PDF poster fallback in offline HTML export', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'slides-video-'));
    try {
      await mkdir(join(dir, 'presentations', 'assets'), { recursive: true });
      const fakeWebm = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x01, 0x02, 0x03, 0x04]);
      const posterSvg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 9"><rect width="16" height="9" fill="#2563eb"/></svg>';
      await writeFile(join(dir, 'presentations', 'assets', 'clip.webm'), fakeWebm);
      await writeFile(join(dir, 'presentations', 'assets', 'poster.svg'), posterSvg);

      const script = `
        import { createDeck } from './src/library';
        import { createTalk, endTalk, talkAssetResponse } from './src/session';
        import { exportDeckArtifact } from './src/export';

        const created = await createDeck('video-demo.mdx', [
          '::slide{id="s1"}',
          '# Product Walkthrough',
          '<Video src="assets/clip.webm" poster="assets/poster.svg" title="Live Demo" loop="true" muted="true" />',
        ].join('\\n'));

        const talk = await createTalk(created.id, created.revision);
        const res = talkAssetResponse(talk, talk.assetToken, 'clip.webm', 'GET', 'bytes=0-3');
        const status = res.status;
        const contentRange = res.headers.get('Content-Range');
        const slice = Array.from(new Uint8Array(await res.arrayBuffer()));
        endTalk(talk, true);

        const exported = await exportDeckArtifact(created.id, { format: 'html' });
        const html = Buffer.from(exported.bytes).toString('utf8');

        console.log(JSON.stringify({
          status,
          contentRange,
          slice,
          hasEmbeddedVideo: html.includes('<video') && html.includes('data:video/webm;base64,'),
          hasPosterFallback: html.includes('slide-video-poster-print') && html.includes('data:image/svg+xml;base64,'),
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
        status: number;
        contentRange: string;
        slice: number[];
        hasEmbeddedVideo: boolean;
        hasPosterFallback: boolean;
      };
      expect(out.status).toBe(206);
      expect(out.contentRange).toBe('bytes 0-3/8');
      expect(out.slice).toEqual([0x1a, 0x45, 0xdf, 0xa3]);
      expect(out.hasEmbeddedVideo).toBe(true);
      expect(out.hasPosterFallback).toBe(true);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 30_000);
});
