import { describe, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { encodeAnimatedGif, resolveExportFrameDelayMs } from '../src/gif-encoder';

describe('Automated Video (.webm) & Animated GIF Export (B-23)', () => {
  test('encodes multi-frame GIF89a with LZW dictionary resets and decodes cleanly in Chromium', async () => {
    expect(resolveExportFrameDelayMs(3.5, 10, 1500)).toBe(3500);
    expect(resolveExportFrameDelayMs(undefined, 2, 1500)).toBe(2000);
    expect(resolveExportFrameDelayMs(undefined, undefined, 100)).toBe(200);

    const width = 96;
    const height = 64;
    const frame1 = new Uint8Array(width * height * 4);
    const frame2 = new Uint8Array(width * height * 4);
    for (let i = 0; i < width * height; i++) {
      // Frame 1: exact solid red (#ef4444)
      frame1[i * 4] = 0xef;
      frame1[i * 4 + 1] = 0x44;
      frame1[i * 4 + 2] = 0x44;
      frame1[i * 4 + 3] = 255;

      // Frame 2: >256 unique RGB colors + pseudo-random pattern to exercise LZW >512..4096 codes
      frame2[i * 4] = (i * 37) & 0xff;
      frame2[i * 4 + 1] = (i * 73) & 0xff;
      frame2[i * 4 + 2] = (i * 151) & 0xff;
      frame2[i * 4 + 3] = 255;
    }

    const gifBytes = encodeAnimatedGif(
      [
        { width, height, rgba: frame1, delayMs: 400 },
        { width, height, rgba: frame2, delayMs: 600 },
      ],
      true,
    );

    expect(Buffer.from(gifBytes.subarray(0, 6)).toString('ascii')).toBe('GIF89a');
    expect(Buffer.from(gifBytes).toString('latin1')).toContain('NETSCAPE2.0');
    expect(gifBytes[gifBytes.length - 1]).toBe(0x3b);

    const browser = await chromium.launch({ headless: true });
    try {
      const page = await browser.newPage();
      const b64 = Buffer.from(gifBytes).toString('base64');
      const decoded = await page.evaluate(async gifB64 => {
        const img = new Image();
        img.src = `data:image/gif;base64,${gifB64}`;
        await img.decode();
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const ctx = canvas.getContext('2d')!;
        ctx.drawImage(img, 0, 0);
        const px = ctx.getImageData(0, 0, 1, 1).data;
        return { w: img.naturalWidth, h: img.naturalHeight, r: px[0], g: px[1], b: px[2] };
      }, b64);
      expect(decoded).toEqual({ w: 96, h: 64, r: 0xef, g: 0x44, b: 0x44 });
    } finally {
      await browser.close();
    }
  }, 25_000);

  test('exports playable .gif and .webm artifacts from a multi-slide deck', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'slides-anim-export-'));
    try {
      const script = `
        import { createDeck } from './src/library';
        import { exportDeckArtifact } from './src/export';

        const created = await createDeck('promo.mdx', [
          '---',
          'slides:',
          '  formatVersion: 1',
          '  title: Product Reel',
          '---',
          '',
          '::slide{id="s1" duration="0.3"}',
          '# Fast Launch',
          '',
          '::slide{id="s2" duration="0.3"}',
          '# Metrics Up',
        ].join('\\n'));

        const gif = await exportDeckArtifact(created.id, { format: 'gif', frameDelayMs: 250 });
        const webm = await exportDeckArtifact(created.id, { format: 'webm', frameDelayMs: 250 });

        console.log(JSON.stringify({
          gifFilename: gif.filename,
          gifMime: gif.mime,
          gifMagic: Buffer.from(gif.bytes.subarray(0, 6)).toString('ascii'),
          gifSize: gif.bytes.byteLength,
          webmFilename: webm.filename,
          webmMime: webm.mime,
          webmMagic: Array.from(webm.bytes.subarray(0, 4)),
          webmSize: webm.bytes.byteLength,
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
        gifFilename: string;
        gifMime: string;
        gifMagic: string;
        gifSize: number;
        webmFilename: string;
        webmMime: string;
        webmMagic: number[];
        webmSize: number;
      };
      expect(out.gifFilename).toBe('Product-Reel.gif');
      expect(out.gifMime).toBe('image/gif');
      expect(out.gifMagic).toBe('GIF89a');
      expect(out.gifSize).toBeGreaterThan(500);
      expect(out.webmFilename).toBe('Product-Reel.webm');
      expect(out.webmMime).toBe('video/webm');
      expect(out.webmMagic).toEqual([0x1a, 0x45, 0xdf, 0xa3]);
      expect(out.webmSize).toBeGreaterThan(1000);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 40_000);
});
