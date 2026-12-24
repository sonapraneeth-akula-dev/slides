import { describe, expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { compileDeck, referencedAssets } from '../src/deck';
import { lintDeck } from '../src/lint';
import { parseIslandAssetReference } from '../src/sample-image-reference';
import { ISLAND_STRICT_CSP, compileSandboxIslandDocument } from '../src/sandbox-island';

describe('Permissioned Sandboxed React / JS Interactive Islands (B-24)', () => {
  test('validates .island.* asset paths, transpiles TSX/HTML islands, and blocks disallowed imports or CSP overrides', async () => {
    expect(parseIslandAssetReference('assets/counter.island.tsx')).toBe('counter.island.tsx');
    expect(parseIslandAssetReference('assets/widgets/sim.island.html')).toBe('widgets/sim.island.html');
    expect(parseIslandAssetReference('assets/plain.js')).toBeNull();
    expect(parseIslandAssetReference('https://evil.example.com/a.island.js')).toBeNull();
    expect(parseIslandAssetReference('assets/../escape.island.ts')).toBeNull();

    const compiled = compileDeck('::slide{id="s1"}\n# Live Widget\n<Sandbox src="assets/counter.island.tsx" title="Counter" height="220" />\n');
    expect(compiled.diagnostics).toEqual([]);
    expect(referencedAssets(compiled.deck!)).toEqual(['counter.island.tsx']);

    const disallowedLint = await lintDeck('::slide{id="s1"}\n<Sandbox src="assets/unsafe.js" />\n');
    expect(disallowedLint.diagnostics.some(d => d.code === 'ASSET_DISALLOWED' && d.permissionBlocked)).toBe(true);

    // Strips attacker CSP meta tag from .island.html and injects ISLAND_STRICT_CSP.
    const sanitizedHtml = compileSandboxIslandDocument(
      'demo.island.html',
      '<html><head><meta http-equiv="Content-Security-Policy" content="default-src *"></head><body><h1>Hi</h1></body></html>',
    );
    expect(sanitizedHtml).not.toContain('default-src *');
    expect(sanitizedHtml).toContain(ISLAND_STRICT_CSP);

    // Rejects node/external module imports and dynamic import().
    expect(() =>
      compileSandboxIslandDocument('bad.island.ts', 'import { readFileSync } from "node:fs";'),
    ).toThrow('Disallowed import');
    expect(() =>
      compileSandboxIslandDocument('dyn.island.js', 'void import("https://evil.example/x.js");'),
    ).toThrow('Dynamic import() is disallowed');
  });

  test('gates script execution behind device-local permission and enforces opaque-origin + zero-network isolation in Chromium', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'slides-sandbox-island-'));
    try {
      await mkdir(join(dir, 'presentations', 'assets'), { recursive: true });
      const tsxIsland = [
        "import { useState } from 'react';",
        'export default function CounterIsland() {',
        '  const [count, setCount] = useState<number>(0);',
        '  const [status, setStatus] = useState<string>("idle");',
        '  const probe = async () => {',
        '    let parentBlocked = false;',
        '    try { void window.parent.document.title; } catch { parentBlocked = true; }',
        '    let netBlocked = false;',
        '    try { await fetch("https://example.com"); } catch { netBlocked = true; }',
        '    setCount(c => c + 1);',
        '    setStatus(`${parentBlocked}:${netBlocked}`);',
        '  };',
        '  return (',
        '    <div>',
        '      <button id="inc-btn" onClick={probe}>Clicks: {count}</button>',
        '      <span id="iso-status">{status}</span>',
        '    </div>',
        '  );',
        '}',
      ].join('\n');
      await writeFile(join(dir, 'presentations', 'assets', 'counter.island.tsx'), tsxIsland, 'utf8');

      const script = `
        import { createDeck } from './src/library';
        import { createTalk, endTalk, talkAssetResponse } from './src/session';
        import { exportDeckArtifact } from './src/export';

        const created = await createDeck('island-demo.mdx', [
          '::slide{id="s1"}',
          '# Interactive Sandbox',
          '<Sandbox src="assets/counter.island.tsx" title="Stateful Counter" height="220" />',
        ].join('\\n'));

        const talk = await createTalk(created.id, created.revision);
        const lanRes = talkAssetResponse(talk, talk.assetToken, 'counter.island.tsx', 'GET');
        const lanHtml = await lanRes.text();
        endTalk(talk, true);

        const exported = await exportDeckArtifact(created.id, { format: 'html' });
        console.log(JSON.stringify({
          lanStatus: lanRes.status,
          lanHasStrictCsp: lanHtml.includes("connect-src 'none'"),
          html: Buffer.from(exported.bytes).toString('utf8'),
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
      const out = JSON.parse(stdout.trim()) as { lanStatus: number; lanHasStrictCsp: boolean; html: string };
      expect(out.lanStatus).toBe(200);
      expect(out.lanHasStrictCsp).toBe(true);

      const browser = await chromium.launch({ headless: true });
      try {
        const page = await browser.newPage();
        await page.setContent(out.html, { waitUntil: 'domcontentloaded' });

        // Before permission grant: zero iframes exist on the slide!
        expect(await page.locator('iframe.slide-sandbox-frame').count()).toBe(0);
        expect(await page.locator('.slide-sandbox-allow').isVisible()).toBe(true);

        // Grant device-local permission -> mounts sandbox="allow-scripts" iframe (no allow-same-origin).
        await page.locator('.slide-sandbox-allow').click();
        const iframeLoc = page.locator('iframe.slide-sandbox-frame');
        expect(await iframeLoc.count()).toBe(1);
        expect(await iframeLoc.getAttribute('sandbox')).toBe('allow-scripts');

        const frame = page.frameLocator('iframe.slide-sandbox-frame');
        await frame.locator('#inc-btn').waitFor({ timeout: 5000 });
        expect(await frame.locator('#inc-btn').textContent()).toBe('Clicks: 0');

        await frame.locator('#inc-btn').click();
        await page.waitForTimeout(80);
        expect(await frame.locator('#inc-btn').textContent()).toBe('Clicks: 1');
        expect(await frame.locator('#iso-status').textContent()).toBe('true:true');

        // Clicking "Stop island" revokes permission and tears down the iframe.
        await page.locator('.slide-sandbox-toggle').click();
        expect(await page.locator('iframe.slide-sandbox-frame').count()).toBe(0);
      } finally {
        await browser.close();
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 35_000);
});
