import { execFile as execFileCb } from 'node:child_process';
import { describe, expect, test } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { compileDeck } from '../src/deck';
import { privateRouter } from '../src/host';
import { grantDeck, removeDeck } from '../src/library';
import { renderDeck } from '../src/presentation-model';
import { computeDeckVisualDiff } from '../src/slide-diff';

const execFileAsync = promisify(execFileCb);

function buildRenderedDeck(source: string) {
  const compiled = compileDeck(source, 'Demo').deck;
  if (!compiled) throw new Error('Expected valid deck');
  return renderDeck(compiled);
}

describe('B-19 visual slide-by-slide diff', () => {
  test('classifies added, removed, modified, and unchanged slides without false positives on index shift', () => {
    const baseSource = `---
slides:
  formatVersion: 1
  title: Roadmap
  master:
    theme: signal
---

::slide{id="s1"}

## Overview

Initial text.

::slide{id="s2"}

## Removed Legacy Slide

::slide{id="s3"}

## Unchanged Metrics

- Revenue +18%
`;
    const draftSource = `---
slides:
  formatVersion: 1
  title: Roadmap
  master:
    theme: midnight
---

::slide{id="s0"}

## New Cover

::slide{id="s1" layout="two-columns"}

## Overview Updated

Updated text.

:::slot{name="right"}
Right column
:::

::slide{id="s3"}

## Unchanged Metrics

- Revenue +18%
`;

    const diff = computeDeckVisualDiff(buildRenderedDeck(baseSource), buildRenderedDeck(draftSource));
    expect(diff.summary).toEqual({
      added: 1,
      removed: 1,
      modified: 1,
      unchanged: 1,
      masterChanged: true,
    });
    expect(diff.entries.map(e => `${e.id}:${e.status}`)).toEqual([
      's0:added',
      's1:modified',
      's2:removed',
      's3:unchanged',
    ]);
    const modifiedS1 = diff.entries.find(e => e.id === 's1')!;
    expect(modifiedS1.changedFields).toEqual(['title', 'layout', 'content']);
  });

  test('baseline API serves disk and git HEAD versions and degrades gracefully when untracked', async () => {
    const tempRepo = await mkdtemp(join(tmpdir(), 'slides-diff-repo-'));
    let grantedId = '';
    try {
      const deckFile = join(tempRepo, 'talk.mdx');
      const v1 = `---\nslides:\n  formatVersion: 1\n  title: V1 Head\n---\n\n::slide{id="a"}\n\n## Commit One\n`;
      const v2 = `---\nslides:\n  formatVersion: 1\n  title: V2 Disk\n---\n\n::slide{id="a"}\n\n## Disk Two\n`;
      await writeFile(deckFile, v1);
      grantedId = (await grantDeck(deckFile)).id;

      const port = 43181;
      const router = privateRouter(port);
      const baseHeaders = { host: `127.0.0.1:${port}` };
      const boot = (await (await router(new Request(`http://127.0.0.1:${port}/api/bootstrap`, { headers: baseHeaders }))).json()) as { token: string };
      const authHeaders = { ...baseHeaders, 'X-Slides-Token': boot.token };

      // Before git init: target=head returns available: false cleanly.
      const uninitRes = await router(new Request(
        `http://127.0.0.1:${port}/api/decks/${encodeURIComponent(grantedId)}/baseline?target=head`,
        { headers: authHeaders },
      ));
      expect(uninitRes.status).toBe(200);
      const uninitJson = (await uninitRes.json()) as { available: boolean; deck: unknown };
      expect(uninitJson.available).toBe(false);
      expect(uninitJson.deck).toBeNull();

      // Initialize git repo, commit v1, then modify disk to v2.
      await execFileAsync('git', ['-C', tempRepo, 'init'], { windowsHide: true });
      await execFileAsync('git', ['-C', tempRepo, 'config', 'user.email', 'test@example.com'], { windowsHide: true });
      await execFileAsync('git', ['-C', tempRepo, 'config', 'user.name', 'Test'], { windowsHide: true });
      await execFileAsync('git', ['-C', tempRepo, 'add', 'talk.mdx'], { windowsHide: true });
      await execFileAsync('git', ['-C', tempRepo, 'commit', '-m', 'init'], { windowsHide: true });
      await writeFile(deckFile, v2);

      const headRes = await router(new Request(
        `http://127.0.0.1:${port}/api/decks/${encodeURIComponent(grantedId)}/baseline?target=head`,
        { headers: authHeaders },
      ));
      const headJson = (await headRes.json()) as { available: boolean; deck: { title: string } | null };
      expect(headJson.available).toBe(true);
      expect(headJson.deck?.title).toBe('V1 Head');

      const diskRes = await router(new Request(
        `http://127.0.0.1:${port}/api/decks/${encodeURIComponent(grantedId)}/baseline?target=disk`,
        { headers: authHeaders },
      ));
      const diskJson = (await diskRes.json()) as { available: boolean; deck: { title: string } | null };
      expect(diskJson.available).toBe(true);
      expect(diskJson.deck?.title).toBe('V2 Disk');
    } finally {
      if (grantedId) await removeDeck(grantedId).catch(() => {});
      await rm(tempRepo, { recursive: true, force: true });
    }
  });
});
