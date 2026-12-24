import { describe, expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveLinkedChartData } from '../src/chart-data-file';
import { compileDeck, referencedAssets } from '../src/deck';
import { parseChartOrLinkedSpec } from '../src/fence-validation';

describe('Local CSV & JSON File-Linked Charts (B-09)', () => {
  test('resolves CSV and JSON row-array/object files into validated ChartData', () => {
    const csvFence = parseChartOrLinkedSpec(JSON.stringify({
      type: 'line',
      src: 'assets/benchmarks.csv',
      labelColumn: 'Month',
      seriesColumns: ['p50', 'p99'],
      unit: 'ms',
    }));
    expect(csvFence.kind).toBe('linked');
    if (csvFence.kind === 'linked') {
      const csvData = resolveLinkedChartData(csvFence.linked, 'Month,p50,p99,ignored\nJan,12,45,999\nFeb,10,38,888\n');
      expect(csvData.labels).toEqual(['Jan', 'Feb']);
      expect(csvData.series).toEqual([
        { name: 'p50', data: [12, 10] },
        { name: 'p99', data: [45, 38] },
      ]);
    }

    const jsonFence = parseChartOrLinkedSpec(JSON.stringify({
      type: 'bar',
      src: 'assets/metrics.json',
    }));
    expect(jsonFence.kind).toBe('linked');
    if (jsonFence.kind === 'linked') {
      const jsonData = resolveLinkedChartData(jsonFence.linked, JSON.stringify([
        { service: 'API', rps: 1200 },
        { service: 'Worker', rps: 850 },
      ]));
      expect(jsonData.labels).toEqual(['API', 'Worker']);
      expect(jsonData.series).toEqual([{ name: 'rps', data: [1200, 850] }]);
    }

    expect(() => parseChartOrLinkedSpec(JSON.stringify({
      type: 'bar',
      src: 'https://evil.example.com/data.csv',
    }))).toThrow('Chart src must be a relative assets/<path>.csv or .json file.');
  });

  test('tracks referenced chart assets, lints missing files, snapshots in session, and inlines in HTML export', async () => {
    const compiled = compileDeck([
      '::slide{id="s1"}',
      '```chart',
      '{"type":"bar","src":"assets/perf.csv"}',
      '```',
    ].join('\n'));
    expect(referencedAssets(compiled.deck!)).toEqual(['perf.csv']);

    const dir = await mkdtemp(join(tmpdir(), 'slides-chart-files-'));
    try {
      await mkdir(join(dir, 'presentations', 'assets'), { recursive: true });
      await writeFile(join(dir, 'presentations', 'assets', 'perf.csv'), 'Stage,Duration\nParse,14\nRender,28\n', 'utf8');

      const script = `
        import { createDeck, deckDirectory } from './src/library';
        import { checkAssetAtDirectory, lintDeck } from './src/lint';
        import { createTalk, endTalk, talkAssetResponse } from './src/session';
        import { exportDeckArtifact } from './src/export';

        const created = await createDeck('linked-chart.mdx', [
          '---',
          'slides:',
          '  formatVersion: 1',
          '  title: "Linked Chart Demo"',
          '---',
          '::slide{id="s1"}',
          '# Benchmarks',
          '\`\`\`chart',
          '{"type":"bar","src":"assets/perf.csv"}',
          '\`\`\`',
        ].join('\\n'));

        const dDir = await deckDirectory(created.id);
        const okLint = await lintDeck(created.text, { checkAsset: rel => checkAssetAtDirectory(dDir, rel) });
        const missingLint = await lintDeck('::slide{id="x"}\\n\`\`\`chart\\n{"type":"bar","src":"assets/missing.csv"}\\n\`\`\`\\n', {
          checkAsset: rel => checkAssetAtDirectory(dDir, rel),
        });

        const talk = await createTalk(created.id, created.revision);
        const assetRes = talkAssetResponse(talk, talk.assetToken, 'perf.csv', 'GET');
        const servedText = await assetRes.text();
        endTalk(talk, true);

        const exported = await exportDeckArtifact(created.id, { format: 'html' });
        const html = Buffer.from(exported.bytes).toString('utf8');

        console.log(JSON.stringify({
          okDiagCount: okLint.diagnostics.filter(d => d.severity === 'error' || d.code === 'ASSET_MISSING').length,
          missingCodes: missingLint.diagnostics.map(d => d.code),
          servedText,
          exportedHasTableValues: html.includes('Parse') && html.includes('Render') && html.includes('28'),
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
        okDiagCount: number;
        missingCodes: string[];
        servedText: string;
        exportedHasTableValues: boolean;
      };
      expect(out.okDiagCount).toBe(0);
      expect(out.missingCodes).toContain('ASSET_MISSING');
      expect(out.servedText).toContain('Parse,14');
      expect(out.exportedHasTableValues).toBe(true);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 30_000);
});
