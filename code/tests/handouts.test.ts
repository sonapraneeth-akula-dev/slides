import { describe, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildHandoutCss, chunkHandoutPages, isValidPdfLayout, pdfLayouts, resolvePdfLayout } from '../src/handouts';
import { aspectRatioSpecs } from '../src/slide-options';

describe('PDF Handouts & Speaker Notes Pages (B-06)', () => {
  test('resolves 2/3/4/6-up handout specs, notes layout, and page chunking', () => {
    for (const layout of pdfLayouts) {
      expect(isValidPdfLayout(layout)).toBe(true);
    }
    expect(isValidPdfLayout('handout-9')).toBe(false);

    const spec3 = resolvePdfLayout('handout-3', aspectRatioSpecs['16:9']);
    expect(spec3).toMatchObject({
      slidesPerPage: 3, columns: 1, rows: 3, ruledLines: true, includeNotes: false, filenameSuffix: '-handout-3up',
    });
    expect(buildHandoutCss(spec3, '16 / 9')).toContain('@page { size: 816px 1056px; margin: 0; }');

    const spec6 = resolvePdfLayout('handout-6', aspectRatioSpecs['16:9']);
    expect(spec6).toMatchObject({ slidesPerPage: 6, columns: 2, rows: 3 });

    const specNotes = resolvePdfLayout('notes', aspectRatioSpecs['16:9']);
    expect(specNotes).toMatchObject({ slidesPerPage: 1, includeNotes: true, filenameSuffix: '-notes' });

    expect(chunkHandoutPages([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(chunkHandoutPages([1, 2, 3, 4, 5, 6, 7], 6)).toEqual([[1, 2, 3, 4, 5, 6], [7]]);
  });

  test('exports multi-up handout PDF without leaking notes and opt-in notes PDF with speaker notes', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'slides-handouts-'));
    try {
      const script = `
        import { createDeck } from './src/library';
        import { exportDeckArtifact } from './src/export';

        const created = await createDeck('handout-demo.mdx', [
          '---',
          'slides:',
          '  formatVersion: 1',
          '  title: "Architecture Handout"',
          '---',
          '::slide{id="s1"}',
          '# Slide One',
          ':::notes',
          'CONFIDENTIAL SPEAKER NOTE ALPHA',
          ':::',
          '::slide{id="s2"}',
          '# Slide Two',
          '::slide{id="s3"}',
          '# Slide Three',
          '::slide{id="s4"}',
          '# Slide Four',
        ].join('\\n'));

        const handoutPdf = await exportDeckArtifact(created.id, { format: 'pdf', pdfLayout: 'handout-3' });
        const notesPdf = await exportDeckArtifact(created.id, { format: 'pdf', pdfLayout: 'notes' });
        const defaultHtml = await exportDeckArtifact(created.id, { format: 'html' });

        const countPdfPages = (bytes: Uint8Array): number => {
          const text = Buffer.from(bytes).toString('latin1');
          return (text.match(/\\/Type\\s*\\/Page\\b/g) || []).length;
        };

        console.log(JSON.stringify({
          handoutName: handoutPdf.filename,
          handoutPages: countPdfPages(handoutPdf.bytes),
          notesName: notesPdf.filename,
          notesPages: countPdfPages(notesPdf.bytes),
          htmlLeaksNotes: Buffer.from(defaultHtml.bytes).toString('utf8').includes('CONFIDENTIAL SPEAKER NOTE ALPHA'),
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
        handoutName: string;
        handoutPages: number;
        notesName: string;
        notesPages: number;
        htmlLeaksNotes: boolean;
      };
      expect(out.handoutName).toBe('Architecture-Handout-handout-3up.pdf');
      expect(out.handoutPages).toBe(2);
      expect(out.notesName).toBe('Architecture-Handout-notes.pdf');
      expect(out.notesPages).toBe(4);
      expect(out.htmlLeaksNotes).toBe(false);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 30_000);
});
