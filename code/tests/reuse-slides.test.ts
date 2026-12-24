import { describe, expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compileDeck } from '../src/deck';
import { privateRouter } from '../src/host';
import { grantDeck, removeDeck } from '../src/library';
import {
  collectSlideAssetReferences,
  extractImportableSlides,
  importSlideBlocksIntoSource,
  rewriteSlideBlockAssets,
} from '../src/reuse-slides';

const SOURCE_DECK = `---
slides:
  formatVersion: 1
  title: Source Deck
---

::slide{id="intro" layout="blank" backgroundImage="assets/cover.png"}

# Quarterly Kickoff

![Chart](assets/charts/q1.svg)

::slide{id="intro-detail" parent="intro"}

## Supporting Detail

[Back to intro](#intro)

\`\`\`mdx
::slide{id="fake-in-fence"}
\`\`\`

::slide{id="closing"}

## Next Steps

<Audio src="assets/clip.mp3" />
`;

const TARGET_DECK = `---
slides:
  formatVersion: 1
  title: Target Deck
---

::slide{id="intro"}

## Existing Intro

::slide{id="agenda"}

## Agenda
`;

describe('B-18 reuse and import slides from local .mdx decks', () => {
  test('extracts slide summaries, ignores fenced ::slide directives, and collects local assets', () => {
    const slides = extractImportableSlides(SOURCE_DECK);
    expect(slides.map(s => s.id)).toEqual(['intro', 'intro-detail', 'closing']);
    expect(slides[0]?.title).toBe('Quarterly Kickoff');
    expect(slides[0]?.layout).toBe('blank');
    expect(slides[0]?.referencedAssets).toEqual(['cover.png', 'charts/q1.svg']);
    expect(slides[1]?.parentId).toBe('intro');
    expect(slides[2]?.referencedAssets).toEqual(['clip.mp3']);
    expect(collectSlideAssetReferences('![Sample](assets/sample-landscape.svg) ![Real](assets/pic.png)')).toEqual(['pic.png']);
  });

  test('deduplicates colliding slide IDs, preserves selected parent hierarchy, and rewrites internal links', () => {
    const slides = extractImportableSlides(SOURCE_DECK);
    const result = importSlideBlocksIntoSource(TARGET_DECK, slides.slice(0, 2), 'intro');
    expect(result.importedIds).toEqual(['intro-2', 'intro-detail']);
    expect(result.idMap).toEqual({ intro: 'intro-2', 'intro-detail': 'intro-detail' });
    expect(result.text).toContain('::slide{id="intro-2" layout="blank" backgroundImage="assets/cover.png"}');
    expect(result.text).toContain('::slide{id="intro-detail" parent="intro-2"}');
    expect(result.text).toContain('[Back to intro](#intro-2)');

    const compiled = compileDeck(result.text).deck;
    expect(compiled?.slides.map(s => s.id)).toEqual(['intro', 'intro-2', 'intro-detail', 'agenda']);
  });

  test('strips parent attribute when child slide is imported without its parent', () => {
    const slides = extractImportableSlides(SOURCE_DECK);
    const childOnly = slides.filter(s => s.id === 'intro-detail');
    const result = importSlideBlocksIntoSource(TARGET_DECK, childOnly);
    expect(result.text).toContain('::slide{id="intro-detail"}');
    expect(result.text).not.toContain('parent=');
    expect(compileDeck(result.text).diagnostics).toHaveLength(0);
  });

  test('rewrites colliding asset references cleanly', () => {
    const rewritten = rewriteSlideBlockAssets(
      '![A](assets/diagram.png) and ![B](assets/diagram.png.bak)',
      { 'diagram.png': 'diagram-imported.png' },
    );
    expect(rewritten).toContain('assets/diagram-imported.png)');
    expect(rewritten).toContain('assets/diagram.png.bak');
  });

  test('API previews and imports slides across granted deck directories while copying referenced assets', async () => {
    const dirA = await mkdtemp(join(tmpdir(), 'slides-import-src-'));
    const dirB = await mkdtemp(join(tmpdir(), 'slides-import-dst-'));
    let srcGrantedId = '';
    let dstGrantedId = '';
    try {
      await mkdir(join(dirA, 'assets'), { recursive: true });
      await mkdir(join(dirB, 'assets'), { recursive: true });
      await writeFile(join(dirA, 'assets', 'shared.svg'), '<svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10"/></svg>');
      await writeFile(join(dirA, 'assets', 'collide.svg'), '<svg xmlns="http://www.w3.org/2000/svg"><circle r="5"/></svg>');
      await writeFile(join(dirB, 'assets', 'collide.svg'), '<svg xmlns="http://www.w3.org/2000/svg"><circle r="99"/></svg>');

      const srcMdx = `---\nslides:\n  formatVersion: 1\n---\n\n::slide{id="reused"}\n\n## Reused Architecture\n\n![Shared](assets/shared.svg)\n![Collide](assets/collide.svg)\n`;
      const dstMdx = `---\nslides:\n  formatVersion: 1\n---\n\n::slide{id="reused"}\n\n## Destination Start\n`;
      const srcPath = join(dirA, 'source-deck.mdx');
      const dstPath = join(dirB, 'dest-deck.mdx');
      await writeFile(srcPath, srcMdx);
      await writeFile(dstPath, dstMdx);

      srcGrantedId = (await grantDeck(srcPath)).id;
      dstGrantedId = (await grantDeck(dstPath)).id;

      const port = 43180;
      const router = privateRouter(port);
      const baseHeaders = { host: `127.0.0.1:${port}` };
      const bootRes = await router(new Request(`http://127.0.0.1:${port}/api/bootstrap`, { headers: baseHeaders }));
      const boot = (await bootRes.json()) as { token: string };
      const authHeaders = { ...baseHeaders, 'X-Slides-Token': boot.token };

      const previewRes = await router(new Request(
        `http://127.0.0.1:${port}/api/decks/${encodeURIComponent(dstGrantedId)}/import-slides?sourceDeckId=${encodeURIComponent(srcGrantedId)}`,
        { headers: authHeaders },
      ));
      expect(previewRes.status).toBe(200);
      const preview = (await previewRes.json()) as { slides: Array<{ id: string; referencedAssets: string[] }> };
      expect(preview.slides).toHaveLength(1);
      expect(preview.slides[0]?.referencedAssets).toEqual(['shared.svg', 'collide.svg']);

      const importRes = await router(new Request(
        `http://127.0.0.1:${port}/api/decks/${encodeURIComponent(dstGrantedId)}/import-slides`,
        {
          method: 'POST',
          headers: { ...authHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sourceDeckId: srcGrantedId,
            slideIds: ['reused'],
            targetText: dstMdx,
            afterSlideId: 'reused',
          }),
        },
      ));
      expect(importRes.status).toBe(200);
      const imported = (await importRes.json()) as { text: string; importedIds: string[]; copiedAssets: string[] };
      expect(imported.importedIds).toEqual(['reused-2']);
      expect(imported.copiedAssets).toEqual(['shared.svg', 'collide-imported.svg']);
      expect(imported.text).toContain('assets/shared.svg');
      expect(imported.text).toContain('assets/collide-imported.svg');
      expect(await Bun.file(join(dirB, 'assets', 'shared.svg')).exists()).toBe(true);
      expect(await Bun.file(join(dirB, 'assets', 'collide-imported.svg')).exists()).toBe(true);
    } finally {
      if (srcGrantedId) await removeDeck(srcGrantedId).catch(() => {});
      if (dstGrantedId) await removeDeck(dstGrantedId).catch(() => {});
      await rm(dirA, { recursive: true, force: true });
      await rm(dirB, { recursive: true, force: true });
    }
  });
});
