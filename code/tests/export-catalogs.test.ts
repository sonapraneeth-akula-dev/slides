import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('standalone HTML export renders through the player with catalogs taken from the embedded payload', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'slides-export-catalogs-'));
  try {
    const script = `
      import { createDeck } from './src/library';
      import { exportDeckArtifact } from './src/export';
      const created = await createDeck('cat.mdx', ['---', 'slides:', '  formatVersion: 1', '  title: Catalog Deck', '---', '', '::slide{id="s1"}', '# One'].join('\\n'));
      const out = await exportDeckArtifact(created.id, { format: 'html' });
      process.stdout.write(Buffer.from(out.bytes).toString('utf8'));
    `;
    const proc = Bun.spawn([process.execPath, '-e', script], {
      cwd: join(import.meta.dir, '..'),
      env: { ...process.env, SLIDES_LIBRARY: dir },
      stdout: 'pipe',
      stderr: 'pipe',
    });
    const [html, stderr, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
    expect(code, stderr).toBe(0);

    expect(html).toContain('class="export-slide"');
    expect(html).toContain('One');
    expect(html).not.toContain('Minimal starter');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}, 40_000);
