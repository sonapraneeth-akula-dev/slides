import { describe, expect, test } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';
import {
  PBKDF2_ITERATIONS,
  decryptHtmlPayload,
  encryptHtmlPayload,
  normalizeExportPassphrase,
} from '../src/encrypted-export';

describe('Passphrase-Encrypted Offline HTML Export (B-21)', () => {
  test('validates passphrases, round-trips AES-256-GCM payloads, and rejects wrong passphrases or tampering', async () => {
    expect(normalizeExportPassphrase('')).toBeUndefined();
    expect(normalizeExportPassphrase(undefined)).toBeUndefined();
    expect(normalizeExportPassphrase('s3cr3t-pass')).toBe('s3cr3t-pass');
    expect(() => normalizeExportPassphrase('abc')).toThrow('between 4 and 256');

    const original = {
      title: 'Confidential Strategy',
      fullCss: 'body { color: #fff; }',
      renderedInnerHtml: '<article class="export-slide"><h1>Top Secret Numbers</h1></article>',
      loop: false,
    };
    const env = await encryptHtmlPayload(original, 'correct-horse-battery');
    expect(env.alg).toBe('AES-256-GCM');
    expect(env.kdf).toBe('PBKDF2-SHA256');
    expect(env.iterations).toBe(PBKDF2_ITERATIONS);
    expect(env.ciphertext).not.toContain('Top Secret');

    const decrypted = await decryptHtmlPayload(env, 'correct-horse-battery');
    expect(decrypted).toEqual(original);

    let wrongFailed = false;
    try {
      await decryptHtmlPayload(env, 'wrong-passphrase');
    } catch {
      wrongFailed = true;
    }
    expect(wrongFailed).toBe(true);

    const rawBytes = Buffer.from(env.ciphertext, 'base64');
    rawBytes[0] ^= 0xff;
    let tamperFailed = false;
    try {
      await decryptHtmlPayload({ ...env, ciphertext: rawBytes.toString('base64') }, 'correct-horse-battery');
    } catch {
      tamperFailed = true;
    }
    expect(tamperFailed).toBe(true);
  });

  test('exports zero-plaintext encrypted HTML and unlocks interactively over offline file:// in Chromium', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'slides-encrypted-html-'));
    try {
      const script = `
        import { createDeck } from './src/library';
        import { exportDeckArtifact } from './src/export';

        const created = await createDeck('board-update.mdx', [
          '---',
          'slides:',
          '  formatVersion: 1',
          '  title: Confidential Board Deck',
          '---',
          '',
          '::slide{id="s1"}',
          '# Project Apollo Revenue',
          'ARR reached $42.7M.',
          '',
          '::slide{id="s2"}',
          '# Expansion Plan',
          'APAC launch in Q3.',
        ].join('\\n'));

        const exported = await exportDeckArtifact(created.id, {
          format: 'html',
          passphrase: 'vault-key-2026',
        });
        console.log(JSON.stringify({
          filename: exported.filename,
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
      const { filename, html } = JSON.parse(stdout.trim()) as { filename: string; html: string };
      expect(filename).toBe('Confidential-Board-Deck-encrypted.html');
      expect(html).not.toContain('Confidential Board Deck');
      expect(html).not.toContain('Project Apollo Revenue');
      expect(html).not.toContain('$42.7M');
      expect(html).toContain('slides-encrypted-envelope');

      const filePath = join(dir, filename);
      await writeFile(filePath, html, 'utf8');

      const browser = await chromium.launch({ headless: true });
      try {
        const page = await browser.newPage();
        await page.goto(pathToFileURL(filePath).href, { waitUntil: 'domcontentloaded' });
        expect(await page.locator('#unlock-form').isVisible()).toBe(true);

        // Wrong passphrase shows error and keeps deck locked.
        await page.locator('#unlock-passphrase').fill('wrong-key');
        await page.locator('#unlock-submit').click();
        await page.waitForFunction(() => document.getElementById('unlock-error')?.textContent?.includes('Incorrect'));
        expect(await page.locator('#export-deck').count()).toBe(0);

        // Correct passphrase decrypts and activates slide navigation.
        await page.locator('#unlock-passphrase').fill('vault-key-2026');
        await page.locator('#unlock-submit').click();
        await page.waitForSelector('#export-deck .export-slide');
        expect(await page.title()).toBe('Confidential Board Deck');
        expect(await page.locator('#export-counter').textContent()).toBe('1 / 2');
        expect(await page.locator('.export-slide[data-active="true"]').textContent()).toContain('Project Apollo Revenue');

        await page.locator('#export-next').click();
        expect(await page.locator('#export-counter').textContent()).toBe('2 / 2');
        expect(await page.locator('.export-slide[data-active="true"]').textContent()).toContain('Expansion Plan');
      } finally {
        await browser.close();
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 35_000);
});
