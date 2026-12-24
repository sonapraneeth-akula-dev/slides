import { describe, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStoreZip, readStoreZipEntries } from '../src/zip';

describe('Slide Image Export — PNG, JPG, SVG & ZIP (B-02)', () => {
  test('round-trips multi-file binary and UTF-8 entries through STORE ZIP archive', () => {
    const encoder = new TextEncoder();
    const entries = [
      { name: '01-intro.png', data: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) },
      { name: '02-architecture.svg', data: encoder.encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>') },
    ];
    const archive = createStoreZip(entries);
    expect(archive[0]).toBe(0x50);
    expect(archive[1]).toBe(0x4b);
    const unpacked = readStoreZipEntries(archive);
    expect(unpacked.map(item => item.name)).toEqual(['01-intro.png', '02-architecture.svg']);
    expect(Array.from(unpacked[0]!.data)).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(new TextDecoder().decode(unpacked[1]!.data)).toContain('<svg');
  });

  test('exports single-slide PNG/JPG/SVG and multi-slide ZIP archive via headless Chromium', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'slides-img-export-'));
    try {
      const script = `
        import { createDeck } from './src/library';
        import { buildSlideSvgDocument, exportDeckArtifact } from './src/export';
        import { readStoreZipEntries } from './src/zip';

        const svgDoc = buildSlideSvgDocument('<div class="stage">Hi</div>', '.stage{color:red}', 1280, 720);
        if (!svgDoc.includes('width="1280" height="720"') || !svgDoc.includes('<foreignObject')) {
          throw new Error('Invalid standalone SVG wrapper');
        }

        const created = await createDeck('img-demo.mdx', [
          '---',
          'slides:',
          '  formatVersion: 1',
          '  title: "Image Export Deck"',
          '---',
          '::slide{id="cover"}',
          '# Cover Slide',
          '::slide{id="summary"}',
          '# Summary Slide',
        ].join('\\n'));

        const singlePng = await exportDeckArtifact(created.id, { format: 'png', slideId: 'cover' });
        const singleJpg = await exportDeckArtifact(created.id, { format: 'jpg', slideId: 'summary' });
        const singleSvg = await exportDeckArtifact(created.id, { format: 'svg', slideId: 'cover' });
        const multiPngZip = await exportDeckArtifact(created.id, { format: 'png' });
        const unpacked = readStoreZipEntries(multiPngZip.bytes);

        let missingErr = 0;
        try {
          await exportDeckArtifact(created.id, { format: 'png', slideId: 'nonexistent' });
        } catch (err) {
          missingErr = (err as { status?: number }).status ?? 500;
        }

        console.log(JSON.stringify({
          pngMime: singlePng.mime,
          pngName: singlePng.filename,
          pngSig: Array.from(singlePng.bytes.slice(0, 4)),
          jpgMime: singleJpg.mime,
          jpgSig: Array.from(singleJpg.bytes.slice(0, 3)),
          svgMime: singleSvg.mime,
          svgText: new TextDecoder().decode(singleSvg.bytes).slice(0, 220),
          zipMime: multiPngZip.mime,
          zipName: multiPngZip.filename,
          zipFiles: unpacked.map(f => ({ name: f.name, sig: Array.from(f.data.slice(0, 4)) })),
          missingErr,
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
        pngMime: string;
        pngName: string;
        pngSig: number[];
        jpgMime: string;
        jpgSig: number[];
        svgMime: string;
        svgText: string;
        zipMime: string;
        zipName: string;
        zipFiles: Array<{ name: string; sig: number[] }>;
        missingErr: number;
      };
      expect(out.pngMime).toBe('image/png');
      expect(out.pngName).toBe('Image-Export-Deck-cover.png');
      expect(out.pngSig).toEqual([0x89, 0x50, 0x4e, 0x47]);
      expect(out.jpgMime).toBe('image/jpeg');
      expect(out.jpgSig).toEqual([0xff, 0xd8, 0xff]);
      expect(out.svgMime).toContain('image/svg+xml');
      expect(out.svgText).toContain('<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720"');
      expect(out.zipMime).toBe('application/zip');
      expect(out.zipName).toBe('Image-Export-Deck-png-slides.zip');
      expect(out.zipFiles).toEqual([
        { name: '01-cover.png', sig: [0x89, 0x50, 0x4e, 0x47] },
        { name: '02-summary.png', sig: [0x89, 0x50, 0x4e, 0x47] },
      ]);
      expect(out.missingErr).toBe(404);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 30_000);
});
