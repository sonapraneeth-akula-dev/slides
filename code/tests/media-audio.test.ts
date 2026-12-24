import { describe, expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compileDeck, referencedAssets } from '../src/deck';
import { lintDeck } from '../src/lint';
import { parseAudioAssetReference } from '../src/sample-image-reference';

describe('Scoped Local Audio Component (B-17)', () => {
  test('validates relative audio extensions and collects referenced audio assets', async () => {
    expect(parseAudioAssetReference('assets/narration.mp3')).toBe('narration.mp3');
    expect(parseAudioAssetReference('assets/chime.wav')).toBe('chime.wav');
    expect(parseAudioAssetReference('assets/clip.ogg')).toBe('clip.ogg');
    expect(parseAudioAssetReference('https://example.com/audio.mp3')).toBeNull();
    expect(parseAudioAssetReference('assets/../secret.mp3')).toBeNull();

    const compiled = compileDeck('::slide{id="s1"}\n# Audio Slide\n<Audio src="assets/narration.mp3" title="Intro Voiceover" />\n');
    expect(compiled.diagnostics).toEqual([]);
    expect(referencedAssets(compiled.deck!)).toEqual(['narration.mp3']);

    const disallowed = await lintDeck('::slide{id="s1"}\n<Audio src="https://evil.example.com/a.mp3" />\n');
    expect(disallowed.diagnostics.some(d => d.code === 'ASSET_DISALLOWED' && d.permissionBlocked)).toBe(true);
  });

  test('serves tokenized audio asset in live talk and base64-embeds audio in offline HTML export', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'slides-audio-'));
    try {
      await mkdir(join(dir, 'presentations', 'assets'), { recursive: true });
      const fakeWav = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x41, 0x56, 0x45]);
      await writeFile(join(dir, 'presentations', 'assets', 'beep.wav'), fakeWav);

      const script = `
        import { createDeck } from './src/library';
        import { createTalk, endTalk, talkAssetResponse } from './src/session';
        import { exportDeckArtifact } from './src/export';

        const created = await createDeck('audio-demo.mdx', [
          '::slide{id="s1"}',
          '# Sound Check',
          '<Audio src="assets/beep.wav" title="Test Beep" />',
        ].join('\\n'));

        const talk = await createTalk(created.id, created.revision);
        const res = talkAssetResponse(talk, talk.assetToken, 'beep.wav', 'GET');
        const mime = res.headers.get('Content-Type');
        const bytes = new Uint8Array(await res.arrayBuffer());
        endTalk(talk, true);

        const exported = await exportDeckArtifact(created.id, { format: 'html' });
        const html = Buffer.from(exported.bytes).toString('utf8');

        console.log(JSON.stringify({
          mime,
          byteLen: bytes.byteLength,
          hasEmbeddedAudio: html.includes('<audio') && html.includes('data:audio/wav;base64,') && html.includes('Test Beep'),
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
      const out = JSON.parse(stdout.trim()) as { mime: string; byteLen: number; hasEmbeddedAudio: boolean };
      expect(out.mime).toBe('audio/wav');
      expect(out.byteLen).toBe(fakeWav.byteLength);
      expect(out.hasEmbeddedAudio).toBe(true);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 30_000);
});
