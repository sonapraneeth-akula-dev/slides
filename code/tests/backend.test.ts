import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtemp, mkdir, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { compileDeck, audienceProjection, referencedAssets } from '../src/deck';
import { publicSnapshot } from '../src/presentation-model';

const source = `---
slides:
  formatVersion: 1
  title: Journey
  master:
    theme: paper
---
::slide{id="root"}
# Root
Paragraph **bold**
:::notes
PRIVATE SECRET
:::
:::reveal{step="1"}
- Reveal
:::
::slide{id="child" parent="root" layout="two-columns"}
# Child
\`\`\`markdown
::slide{id="not-real"}
:::
\`\`\`
::slide{id="end"}
# End`;

describe('compiler and audience projection', () => {
  test('orders hierarchy, locates source and keeps fenced directives literal', () => {
    const { deck, diagnostics } = compileDeck(source);
    expect(diagnostics).toEqual([]);
    expect(deck?.slides.map(s => [s.id, s.number])).toEqual([['root', '1'], ['child', '1.1'], ['end', '2']]);
    expect(deck?.slides[1].items.some(item => item.text.includes('not-real'))).toBe(true);
    const publicSlide = audienceProjection(deck!, 'root', 0);
    expect(JSON.stringify(publicSlide)).not.toContain('PRIVATE SECRET');
    expect(JSON.stringify(publicSlide)).not.toContain('Reveal');
    expect(audienceProjection(deck!, 'root', 1).slide.items.some(item => item.text.includes('Reveal'))).toBe(true);
  });

  test('invalid metadata, cycles, ids, reveal gaps and unclosed fences report errors', () => {
    const inputs = [
      '::slide{id="a"}\n::slide{id="a"}',
      '::slide{id="a" parent="b"}\n::slide{id="b" parent="a"}',
      '::slide{id="a" parent="missing"}',
      '::slide{id="a"}\n:::reveal{step="2"}\ntext\n:::',
      '::slide{id="a"}\n```js\nalert(1)',
      '---\nslides:\n  master:\n    theme: imaginary\n---\n::slide{id="a"}'
    ];
    for (const input of inputs) {
      const result = compileDeck(input);
      expect(result.deck).toBeNull();
      expect(result.diagnostics.length).toBeGreaterThan(0);
      expect(result.diagnostics.every(d => d.line > 0 && d.column > 0)).toBe(true);
    }
  });

  test('rejects markup execution outside code fences', () => {
    expect(compileDeck('::slide{id="a"}\n<img src=x onerror="alert(1)">').deck).toBeNull();
    expect(compileDeck('::slide{id="a"}\n```html\n<img src=x onerror="alert(1)">\n```').deck).not.toBeNull();
  });

  test('uses filename for placeholder titles and validates metadata positions', () => {
    const input = `---
slides:
  title: Untitled presentation
  master:
    footerNumber: true
    metadataTopCenter: slideTitle
    metadataBottomRight: slideNumber
---
::slide{id="one"}
# First`;
    expect(compileDeck(input, 'Quarterly report').deck?.title).toBe('Quarterly report');
    expect(compileDeck(input.replace('Untitled presentation', 'My custom title'), 'Quarterly report').deck?.title).toBe('My custom title');
    expect(compileDeck(input.replace('metadataTopCenter: slideTitle', 'metadataTopCenter: arbitrary'), 'Quarterly report').deck).toBeNull();
    const grouped = input.replace('    metadataTopCenter: slideTitle\n    metadataBottomRight: slideNumber',
      '    metadata:\n      metadataTopCenter: slideTitle\n      metadataBottomRight: slideNumber');
    const compiled = compileDeck(grouped);
    expect(compiled.diagnostics).toEqual([]);
    expect(compiled.deck?.master.metadataTopCenter).toBe('slideTitle');
    expect(compiled.deck?.master.metadataBottomRight).toBe('slideNumber');
    expect(compiled.deck?.master).not.toHaveProperty('metadata');
    expect(audienceProjection(compiled.deck!, 'one', 0).master.metadataBottomRight).toBe('slideNumber');
    for (const invalid of [
      grouped.replace('metadataTopCenter: slideTitle', 'metadataTopCenter: arbitrary'),
      grouped.replace('metadataTopCenter: slideTitle', 'metadataUnknown: slideTitle'),
      grouped.replace('metadata:\n      metadataTopCenter: slideTitle\n      metadataBottomRight: slideNumber', 'metadata: none'),
      grouped.replace('    metadata:\n', '    metadataTopCenter: slideTitle\n    metadata:\n')
    ]) expect(compileDeck(invalid).deck).toBeNull();
    expect(compileDeck(grouped.replace('    metadata:\n', '    metadataTopCenter: slideTitle\n    metadata:\n'))
      .diagnostics.some(diagnostic => diagnostic.message.includes('Duplicate metadata position'))).toBe(true);
  });

  test('validates slide-level sections and metadata and preserves overrides in audience snapshots', () => {
    const input = `---
slides:
  master:
    metadata:
      metadataBottomRight: slideNumber
---
::slide{id="one" section="Findings" theme="midnight" accentBar="teal" eyebrow="TRACK 1 · ARCHITECTURE" subtitle="Decoupled five-stage pipeline" metadataBottomRight="none" metadataTopLeft="slideTitle" layout="title-image-left"}
# First
:::slot{name="image"}
![Example](assets/sample-landscape.svg)
:::`;
    const compiled = compileDeck(input);
    expect(compiled.diagnostics).toEqual([]);
    expect(compiled.deck?.slides[0].section).toBe('Findings');
    expect(compiled.deck?.slides[0].theme).toBe('midnight');
    expect(compiled.deck?.slides[0].eyebrow).toBe('TRACK 1 · ARCHITECTURE');
    expect(compiled.deck?.slides[0].subtitle).toBe('Decoupled five-stage pipeline');
    const projected = audienceProjection(compiled.deck!, 'one', 0);
    expect(projected.slide.theme).toBe('midnight');
    expect(projected.slide.eyebrow).toBe('TRACK 1 · ARCHITECTURE');
    expect(projected.slide.subtitle).toBe('Decoupled five-stage pipeline');
    expect(compileDeck(input.replace('theme="midnight"', 'theme="neon"')).deck).toBeNull();
    expect(compiled.deck?.slides[0].metadata).toEqual({ metadataBottomRight: 'none', metadataTopLeft: 'slideTitle' });
    expect(projected.slide.metadata).toEqual(compiled.deck!.slides[0].metadata);
    const snapshot = publicSnapshot({
      schemaVersion: 1, sessionId: 'test', sequence: 1, slideId: 'one', step: 0,
      stage: { title: 'Demo', master: compiled.deck!.master, total: 1, slide: projected.slide },
      overlay: { marks: [], blackout: false, canvas: false },
    });
    expect(snapshot.stage.slides[0].theme).toBe('midnight');
    expect(snapshot.stage.slides[0].eyebrow).toBe('TRACK 1 · ARCHITECTURE');
    expect(snapshot.stage.slides[0].subtitle).toBe('Decoupled five-stage pipeline');
    expect(snapshot.stage.slides[0].accentBar).toBe('teal');
    expect(snapshot.stage.slides[0].metadata).toEqual({ metadataBottomRight: 'none', metadataTopLeft: 'slideTitle' });
    for (const directive of [
      'section=""', 'section="<script>"', 'metadataBottomRight="invalid"',
      'metadataUnknown="none"', 'metadataBottomRight="none" metadataBottomRight="slideNumber"',
      'hideTitle="yes"', 'title=""', 'title="<b>bad</b>"'
    ]) expect(compileDeck(input.replace('section="Findings"', directive)).deck).toBeNull();

    const hiddenAndTitleless = compileDeck(`::slide{id="hidden" hideTitle="true"}
# Hidden heading
Body stays visible

::slide{id="titleless" title="Custom label"}
Direct body with no heading
`);
    expect(hiddenAndTitleless.diagnostics).toEqual([]);
    expect(hiddenAndTitleless.deck?.slides[0]).toMatchObject({ id: 'hidden', title: 'Hidden heading', hideTitle: true });
    expect(hiddenAndTitleless.deck?.slides[1]).toMatchObject({ id: 'titleless', title: 'Custom label' });
    expect(audienceProjection(hiddenAndTitleless.deck!, 'hidden', 0).slide.hideTitle).toBe(true);
  });

  test('bundled feature tour is a valid comprehensive authored deck', async () => {
    const source = await readFile(join(process.cwd(), 'public', 'feature-tour.mdx'), 'utf8');
    const compiled = compileDeck(source);
    expect(compiled.diagnostics).toEqual([]);
    expect(compiled.deck?.slides.length).toBe(23);
    expect(new Set(compiled.deck?.slides.map(slide => slide.layout))).toEqual(new Set([
      'title-content', 'title-image-left', 'title-image-right', 'two-columns',
      'three-columns', 'picture-text', 'image-full', 'blank'
    ]));
    expect(compiled.deck?.slides.find(slide => slide.id === 'key-ideas')?.parent).toBe('story');
    expect(compiled.deck?.slides.find(slide => slide.id === 'image-only')?.metadata.metadataBottomRight).toBe('none');
    expect(compiled.deck?.slides.find(slide => slide.id === 'perf-metrics')).toMatchObject({
      title: 'Performance metrics',
      hideTitle: true,
    });
    expect(compiled.deck?.slides.find(slide => slide.id === 'architecture-flow')?.title)
      .toContain('End-to-End 4-Plane Flow');
    expect(compiled.deck?.slides.find(slide => slide.id === 'inference-optimization')?.title)
      .toBe('Inference Optimization: Turning 1–2% Idle GPUs into Tensor-Core Speed');
  });

  test('accepts only static built-in components with string attributes', async () => {
    const source = await readFile(join(process.cwd(), 'public', 'feature-tour.mdx'), 'utf8');
    const line = 'Plain **Markdown** inside every card.';
    expect(compileDeck(source.replace(line, '<Mark note="tip">text</Mark> and <Mark>more</Mark>')).deck).not.toBeNull();
    expect(compileDeck(source.replace(line, '<Badge tone="red">Alert</Badge> and `C++ <Templates>`')).deck).not.toBeNull();
    expect(compileDeck(`::slide{id="split-test"}\n<Split ratio="58-42">\n<Card tone="teal" title="Pillars">\n<Steps>\n<StepItem num="1" tone="teal" title="Slope">\nMedian slope.\n</StepItem>\n</Steps>\n</Card>\n<Stack>\n<Card tone="dark" eyebrow="SCORECARD" stat="30.5% -> 17.7%">\nClean.\n</Card>\n</Stack>\n</Split>\n`).deck).not.toBeNull();
    expect(compileDeck(`::slide{id="rows-flow"}\n<SectionLabel>\nTRACKS\n</SectionLabel>\n<Flow layout="rows" variant="plain" tone="teal">\n<Lane title="Track 1" subtitle="Scale" tone="blue">\n<Step id="a" num="1" title="Mar" badge="W0">\nInit\n</Step>\n<Step id="b" num="2" title="Nov" tone="teal" badge="W5">\nLive\n</Step>\n</Lane>\n<Arrow from="a" to="b" />\n</Flow>\n<Card tone="blue" badge="TAG" badgerow="inline" statpos="below" stat="10x" title="Banner" columns="2">\n<Col title="One">\nA\n</Col>\n<Col title="Two">\nB\n</Col>\n</Card>\n<BadgeList>\n<BadgeRow tone="red" label="Alert">\nPage team\n</BadgeRow>\n</BadgeList>\n`).deck).not.toBeNull();
    expect(compileDeck(`::slide{id="banner-test" title="Banner"}\n<Banner tag="01 / 03" kicker="KICKER" title="Heading">\n<Stat tone="teal" value="30%" label="Target" />\n</Banner>\n<Cards columns="2">\n<Card tone="blue" accent="top" num="1" title="Case 1" badge="PR #1" badgetone="muted" badgerow="right">\n<Box tone="red">\n<Status tone="red">THE PROBLEM:</Status> Slow.\n</Box>\n<Box tone="blue" title="FIX">\n<Flow variant="compact" tone="blue">\n<Step title="In" tone="slate">\nA\n</Step>\n<Step title="Out" tone="teal">\nB\n</Step>\n</Flow>\n</Box>\n</Card>\n</Cards>\n<Card tone="teal" variant="strip" sidelabel="HOW|IT WORKED" columns="2">\n<Col title="1. Fast">\nDone.\n</Col>\n<Col title="2. Verified">\nProof.\n</Col>\n</Card>\n`).deck).not.toBeNull();
    for (const unsafe of ['<div>html</div>', '<Card onClick={run}>', '<Mark note={x}>text</Mark>', '<Callout type="tip" {...props}>'])
      expect(compileDeck(source.replace(line, unsafe)).deck, unsafe).toBeNull();
  });

  test('validates heading alignment and bounded slide spacing while retaining legacy footer numbers', () => {
    const input = `---
slides:
  master:
    headingPlacement: center
    marginLeft: 0
    marginRight: 20
    paddingTop: 3.5
    footerNumber: true
---
::slide{id="one"}
# First`;
    expect(compileDeck(input).diagnostics).toEqual([]);
    for (const [original, invalid] of [
      ['headingPlacement: center', 'headingPlacement: bottom'],
      ['headingPlacement: center', 'headingPlacement: 42'],
      ['marginLeft: 0', 'marginLeft: -1'],
      ['marginLeft: 0', 'marginLeft: 21'],
      ['marginLeft: 0', 'marginLeft: "5"'],
      ['paddingTop: 3.5', 'paddingTop: 21'],
      ['footerNumber: true', 'footerNumber: yes']
    ]) {
      expect(compileDeck(input.replace(original, invalid)).deck).toBeNull();
    }
    expect(compileDeck(input.replace('    footerNumber: true\n', '')).deck).not.toBeNull();
  });

  test('accepts installed font family names without allowing malformed font values', () => {
    const input = `---
slides:
  master:
    headingFont: Aptos Display
    bodyFont: Noto Sans
    codeFont: Cascadia Code
---
::slide{id="one"}
# First`;
    expect(compileDeck(input).diagnostics).toEqual([]);
    for (const invalid of [
      'headingFont: "Aptos; color: red"',
      'headingFont: " Missing"',
      'headingFont: 42',
      `headingFont: ${'A'.repeat(121)}`
    ]) expect(compileDeck(input.replace('headingFont: Aptos Display', invalid)).deck).toBeNull();
  });
});

let dir: string;
let library: typeof import('../src/library');
let session: typeof import('../src/session');

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'slides-backend-'));
  process.env.SLIDES_LIBRARY = dir;
  library = await import('../src/library');
  session = await import('../src/session');
});
afterAll(async () => { if (dir) await rm(dir, { recursive: true, force: true }); });

describe('persistent library and presentation', () => {
  test('copies the bundled sample image once, serves it only at its fixed route, and rejects modifications', async () => {
    const { privateRouter } = await import('../src/host');
    const route = privateRouter(12345);
    const request = (path: string, method = 'GET') =>
      route(new Request(`http://127.0.0.1:12345${path}`, { method, headers: { host: '127.0.0.1:12345' } }));
    expect((await request('/api/bootstrap')).status).toBe(200);
    const bundled = await readFile(join(process.cwd(), 'public', 'sample-landscape.svg'));
    const installed = join(dir, 'assets', 'sample-landscape.svg');
    expect(await readFile(installed)).toEqual(bundled);
    const response = await request('/api/sample-image');
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/svg+xml');
    expect(response.headers.get('content-security-policy')).toContain('sandbox');
    expect(Buffer.from(await response.arrayBuffer())).toEqual(bundled);
    expect((await request('/api/sample-image', 'HEAD')).status).toBe(200);
    expect((await request('/api/other.svg')).status).toBe(403);
    try {
      await writeFile(installed, '<svg onload="alert(1)"/>');
      expect((await request('/api/sample-image')).status).toBe(409);
      expect(await readFile(installed, 'utf8')).toContain('onload');
    } finally { await writeFile(installed, bundled); }
  });

  test('uses a home directory by default and preserves the explicit library override', () => {
    expect(library.defaultLibraryRoot).toBe(join(homedir(), '.slides'));
    expect(library.libraryRoot).toBe(dir);
    expect(library.presentationsRoot).toBe(join(dir, 'presentations'));
    expect(library.featureToursRoot).toBe(join(dir, 'feature-tours'));
  });

  test('organizes existing tours and personal decks without overwriting edits', async () => {
    const workspace = await mkdtemp(join(tmpdir(), 'slides-organize-'));
    const app = join(workspace, '.slides');
    const personal = join(workspace, 'Presentations');
    const tours = join(app, 'feature-tours');
    const oldTour = join(app, 'Slides-Feature-Tour.md');
    const oldDeck = join(app, 'My-Talk.md');
    const external = join(workspace, 'external.md');
    try {
      await mkdir(app);
      await writeFile(oldTour, source.replace('title: Journey', 'title: Edited tour'));
      await writeFile(oldDeck, source);
      await writeFile(external, source);
      const tourId = library.deckId('Slides-Feature-Tour.md');
      const deckId = library.deckId('My-Talk.md');
      await writeFile(join(app, '.slides-library.json'), JSON.stringify({
        entries: { [tourId]: oldTour, [deckId]: oldDeck, 'ext-example': external }, hidden: [tourId],
      }));
      await library.organizeLibrary(app, personal, tours);
      expect(await readFile(join(tours, 'Slides-Feature-Tour.md'), 'utf8')).toContain('Edited tour');
      expect(await readFile(join(personal, 'My-Talk.md'), 'utf8')).toBe(source);
      await expect(readFile(oldTour)).rejects.toMatchObject({ code: 'ENOENT' });
      await expect(readFile(oldDeck)).rejects.toMatchObject({ code: 'ENOENT' });
      const index = JSON.parse(await readFile(join(app, '.slides-library.json'), 'utf8')) as {
        entries: Record<string, string>; hidden: string[]
      };
      const newTourId = library.featureTourDeckId('Slides-Feature-Tour.md');
      expect(index.entries).toEqual({
        [newTourId]: join(tours, 'Slides-Feature-Tour.md'),
        [deckId]: join(personal, 'My-Talk.md'),
        'ext-example': external,
      });
      expect(index.hidden).toEqual([newTourId]);
      expect(await readFile(external, 'utf8')).toBe(source);
      await library.organizeLibrary(app, personal, tours);
      expect(await readFile(join(app, '.slides-library.json'), 'utf8')).toBe(JSON.stringify(index));
    } finally { await rm(workspace, { recursive: true, force: true }); }
  });

  test('does not move older decks when a different destination already exists', async () => {
    const workspace = await mkdtemp(join(tmpdir(), 'slides-organize-conflict-'));
    const app = join(workspace, '.slides');
    const personal = join(workspace, 'Presentations');
    try {
      await mkdir(app);
      await mkdir(personal);
      await writeFile(join(app, 'My-Talk.md'), source);
      await writeFile(join(personal, 'My-Talk.md'), '# Different');
      await expect(library.organizeLibrary(app, personal, join(app, 'feature-tours')))
        .rejects.toThrow('different contents');
      expect(await readFile(join(app, 'My-Talk.md'), 'utf8')).toBe(source);
      expect(await readFile(join(personal, 'My-Talk.md'), 'utf8')).toBe('# Different');
    } finally { await rm(workspace, { recursive: true, force: true }); }
  });

  test('duplicates a tour into presentations and keeps renamed tours in app storage', async () => {
    const tour = await library.createDeck('Slides-Feature-Tour.md', source, 'tour');
    expect(tour.id).toBe(library.featureTourDeckId('Slides-Feature-Tour.md'));
    const personal = await library.duplicateDeck(tour.id, 'My-Tour.md');
    expect(personal.id).toBe(library.deckId('My-Tour.md'));
    expect(await readFile(join(library.presentationsRoot, 'My-Tour.md'), 'utf8')).toBe(source);
    const renamed = await library.renameDeck(tour.id, 'Slides-Feature-Tour-Renamed.md', tour.revision);
    expect(renamed.id).toBe(library.featureTourDeckId('Slides-Feature-Tour-Renamed.md'));
    expect(await readFile(join(library.featureToursRoot, 'Slides-Feature-Tour-Renamed.md'), 'utf8')).toBe(source);
    const entries = await library.listDecks();
    expect(entries.find(entry => entry.id === personal.id)?.kind).toBe('presentation');
    expect(entries.find(entry => entry.id === renamed.id)?.kind).toBe('tour');
    await library.removeDeck(renamed.id);
    expect((await library.listDecks()).some(entry => entry.id === renamed.id)).toBe(false);
  });

  test('reuses unchanged tour files, removes redundant copies, and preserves edits', async () => {
    const current = (await readFile(join(process.cwd(), 'public', 'feature-tour.mdx'), 'utf8')).replace(/\r\n/g, '\n');
    const older = current.replace('# A reveal and private notes', '# A previous reveal and private notes');
    expect(older).not.toBe(current);
    const marker = createHash('sha256').update(older).digest('hex');
    const previous = older.replace('slides:\n', `slides:\n  # Bundled feature tour: ${marker}\n`);
    const original = await library.createDeck('Slides-Feature-Tour-10.md', previous, 'tour');
    const { privateRouter } = await import('../src/host');
    const route = privateRouter(12346);
    const url = 'http://127.0.0.1:12346/api';
    const headers = { host: '127.0.0.1:12346' };
    const { token } = await (await route(new Request(`${url}/bootstrap`, { headers }))).json() as { token: string };
    const demo = async () => {
      const response = await route(new Request(`${url}/library`, {
        method: 'POST',
        headers: { ...headers, 'X-Slides-Token': token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'demo' }),
      }));
      expect(response.status).toBe(201);
      return (await response.json()) as { id: string };
    };
    const canonicalId = library.featureTourDeckId('Slides-Feature-Tour.mdx');
    expect((await demo()).id).toBe(canonicalId);
    const refreshed = await library.openDeck(canonicalId);
    expect(refreshed.text).toContain('# A reveal and private notes');
    expect(refreshed.text).not.toContain('# A previous reveal and private notes');
    await expect(readFile(join(library.featureToursRoot, 'Slides-Feature-Tour-10.md')))
      .rejects.toMatchObject({ code: 'ENOENT' });
    const catalog = JSON.parse(await readFile(join(library.libraryRoot, '.slides-library.json'), 'utf8')) as {
      entries: Record<string, string>;
    };
    expect(catalog.entries[canonicalId]).toBe(join(library.featureToursRoot, 'Slides-Feature-Tour.mdx'));
    expect(catalog.entries[original.id]).toBeUndefined();

    const redundant = await library.createDeck('Slides-Feature-Tour-11.md', refreshed.text, 'tour');
    expect((await demo()).id).toBe(canonicalId);
    await expect(readFile(join(library.featureToursRoot, 'Slides-Feature-Tour-11.md')))
      .rejects.toMatchObject({ code: 'ENOENT' });
    expect((await library.listDecks()).some(entry => entry.id === redundant.id)).toBe(false);

    const edited = await library.createDeck('Slides-Feature-Tour-10.md',
      previous.replace('# A previous reveal and private notes', '# My personalized tour'), 'tour');
    expect((await demo()).id).toBe(canonicalId);
    expect((await library.openDeck(edited.id)).text).toContain('# My personalized tour');
    await library.deleteDeck(edited.id, edited.revision, true);
    const latest = await library.openDeck(canonicalId);
    await library.deleteDeck(canonicalId, latest.revision, true);
  });

  test('normalizes a markerless numbered tour without replacing an edited canonical tour', async () => {
    const current = await readFile(join(process.cwd(), 'public', 'feature-tour.mdx'), 'utf8');
    const numbered = await library.createDeck('Slides-Feature-Tour-2.md', current, 'tour');
    const { privateRouter } = await import('../src/host');
    const route = privateRouter(12347);
    const url = 'http://127.0.0.1:12347/api';
    const headers = { host: '127.0.0.1:12347' };
    const { token } = await (await route(new Request(`${url}/bootstrap`, { headers }))).json() as { token: string };
    const demo = async () => {
      const response = await route(new Request(`${url}/library`, {
        method: 'POST',
        headers: { ...headers, 'X-Slides-Token': token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'demo' }),
      }));
      expect(response.status).toBe(201);
      return (await response.json()) as { id: string };
    };
    const canonicalId = library.featureTourDeckId('Slides-Feature-Tour.mdx');
    expect((await demo()).id).toBe(canonicalId);
    expect((await demo()).id).toBe(canonicalId);
    await expect(readFile(join(library.featureToursRoot, 'Slides-Feature-Tour-2.md')))
      .rejects.toMatchObject({ code: 'ENOENT' });
    const refreshed = await library.openDeck(canonicalId);
    expect(refreshed.text).toContain('# Bundled feature tour:');
    expect((await library.listDecks()).some(entry => entry.id === numbered.id)).toBe(false);

    const edited = refreshed.text.replace('# A reveal and private notes', '# My personalized tour');
    await library.saveDeck(canonicalId, refreshed.revision, edited);
    expect((await demo()).id).toBe(canonicalId);
    expect((await library.openDeck(canonicalId)).text).toBe(edited);

    const next = (await library.openDeck(canonicalId)).text.replace(
      /(# Bundled feature tour: )[a-f0-9]{64}/, `$1${'0'.repeat(64)}`);
    const changed = await library.saveDeck(canonicalId, (await library.openDeck(canonicalId)).revision, next);
    const numberedId = library.featureTourDeckId('Slides-Feature-Tour-2.mdx');
    expect((await demo()).id).toBe(numberedId);
    expect((await library.openDeck(canonicalId)).text).toBe(next);
    expect((await library.openDeck(numberedId)).text).toContain('# A reveal and private notes');
    expect((await demo()).id).toBe(numberedId);
    await library.deleteDeck(canonicalId, changed.revision, true);
    const latest = await library.openDeck(numberedId);
    await library.deleteDeck(numberedId, latest.revision, true);
  });

  test('imports legacy decks and catalog without removing or overwriting existing files', async () => {
    const workspace = await mkdtemp(join(tmpdir(), 'slides-migration-'));
    try {
      const legacy = join(workspace, 'legacy');
      const home = join(workspace, '.slides');
      const external = join(workspace, 'external.md');
      await mkdir(join(legacy, 'nested'), { recursive: true });
      await mkdir(home);
      await writeFile(join(legacy, 'nested', 'archive.mdx'), source);
      await writeFile(join(legacy, 'hidden.md'), source);
      await writeFile(join(home, 'existing.md'), '# Existing');
      await writeFile(external, '# External');
      const archiveId = library.deckId(join('nested', 'archive.mdx'));
      const hiddenId = library.deckId('hidden.md');
      const existingId = library.deckId('existing.md');
      await writeFile(join(legacy, '.slides-library.json'), JSON.stringify({
        entries: { [archiveId]: join(legacy, 'nested', 'archive.mdx'), [hiddenId]: join(legacy, 'hidden.md'), 'ext-example': external },
        hidden: [hiddenId]
      }));
      await writeFile(join(home, '.slides-library.json'), JSON.stringify({
        entries: { [existingId]: join(home, 'existing.md') }, hidden: []
      }));
      await library.migrateLegacyLibrary(legacy, home);
      expect(await readFile(join(home, 'nested', 'archive.mdx'), 'utf8')).toBe(source);
      expect(await readFile(join(legacy, 'nested', 'archive.mdx'), 'utf8')).toBe(source);
      const imported = JSON.parse(await readFile(join(home, '.slides-library.json'), 'utf8')) as {
        entries: Record<string, string>; hidden: string[]
      };
      expect(imported.entries).toEqual({
        [existingId]: join(home, 'existing.md'),
        [archiveId]: join(home, 'nested', 'archive.mdx'),
        [hiddenId]: join(home, 'hidden.md'),
        'ext-example': external
      });
      expect(imported.hidden).toEqual([hiddenId]);
      await library.migrateLegacyLibrary(legacy, home);
      expect(await readFile(join(home, '.slides-library.json'), 'utf8')).toBe(JSON.stringify(imported));
    } finally { await rm(workspace, { recursive: true, force: true }); }
  });

  test('refuses to overwrite a different deck during migration', async () => {
    const workspace = await mkdtemp(join(tmpdir(), 'slides-migration-conflict-'));
    try {
      const legacy = join(workspace, 'legacy');
      const home = join(workspace, '.slides');
      await mkdir(legacy);
      await mkdir(home);
      await writeFile(join(legacy, 'talk.md'), '# Old');
      await writeFile(join(home, 'talk.md'), '# New');
      await expect(library.migrateLegacyLibrary(legacy, home)).rejects.toThrow('different contents');
      expect(await readFile(join(home, 'talk.md'), 'utf8')).toBe('# New');
      expect(await readFile(join(legacy, 'talk.md'), 'utf8')).toBe('# Old');
    } finally { await rm(workspace, { recursive: true, force: true }); }
  });

  test('create API converts title spaces to filename hyphens without changing deck title', async () => {
    const { privateRouter } = await import('../src/host');
    const route = privateRouter(12345);
    const headers = { host: '127.0.0.1:12345', 'Content-Type': 'application/json' };
    const bootstrap = await (await route(new Request('http://127.0.0.1:12345/api/bootstrap', { headers }))).json();
    const create = (name: string) => route(new Request('http://127.0.0.1:12345/api/library', {
      method: 'POST', headers: { ...headers, 'X-Slides-Token': bootstrap.token },
      body: JSON.stringify({ action: 'create', name }),
    }));

    const result = await create('Quarterly  Review');
    expect(result.status).toBe(201);
    const { id } = await result.json();
    expect(id).toBe(library.deckId('Quarterly-Review.mdx'));
    expect((await library.openDeck(id)).deck?.title).toBe('Quarterly  Review');
    expect(await readFile(join(library.presentationsRoot, 'Quarterly-Review.mdx'), 'utf8')).toContain('title: "Quarterly  Review"');
    const md = await create('Team Plan.md');
    expect(md.status).toBe(201);
    expect((await md.json()).id).toBe(library.deckId('Team-Plan.md'));
    expect((await library.openDeck(library.deckId('Team-Plan.md'))).deck?.title).toBe('Team Plan');
    expect((await create('Quarterly Review')).status).toBe(409);
    expect((await create('example.txt')).status).toBe(400);
  });

  test('creates/opens, saves confirmed bytes and detects external edit without data loss', async () => {
    const initial = await library.createDeck('study.md', source);
    expect((await library.listDecks()).map(d => d.name)).toContain('study.md');
    expect(initial.deck?.slides.length).toBe(3);
    const saved = await library.saveDeck(initial.id, initial.revision, source.replace('Paragraph **bold**', 'Edited'));
    expect((await readFile(join(library.presentationsRoot, 'study.md'), 'utf8'))).toContain('Edited');
    expect(saved.revision).not.toBe(initial.revision);
    await writeFile(join(library.presentationsRoot, 'study.md'), source);
    try {
      await library.saveDeck(initial.id, saved.revision, 'draft not lost');
      throw new Error('Expected conflict');
    } catch (error) {
      expect(error).toBeInstanceOf(library.LibraryError);
      expect((error as InstanceType<typeof library.LibraryError>).status).toBe(409);
      expect((error as InstanceType<typeof library.LibraryError>).details).toMatchObject({ diskText: source, draftText: 'draft not lost' });
    }
    expect(await readFile(join(library.presentationsRoot, 'study.md'), 'utf8')).toBe(source);
  });

  test('names opened placeholder decks after their file', async () => {
    const opened = await library.createDeck('from-file.md', source.replace('title: Journey', 'title: Untitled presentation'));
    expect(opened.deck?.title).toBe('from-file');
    expect((await library.openDeck(opened.id)).deck?.title).toBe('from-file');
  });

  test('rejects traversal, unsupported extension and duplicate creates', async () => {
    expect(() => library.deckId('../escape.md')).not.toThrow();
    await expect(library.openDeck(library.deckId('../escape.md'))).rejects.toThrow();
    await expect(library.openDeck(library.deckId('x.js'))).rejects.toThrow();
    await expect(library.createDeck('../escape.md', source)).rejects.toThrow();
    await expect(library.createDeck('study.md', source)).rejects.toThrow();
  });

  test('rejects directory junctions/symlinks while accepting canonical aliases', async () => {
    const workspace = await mkdtemp(join(tmpdir(), 'slides-symlink-'));
    try {
      const target = join(workspace, 'real');
      const linked = join(workspace, 'linked');
      await mkdir(target);
      await writeFile(join(target, 'external.mdx'), source);
      await symlink(target, linked, process.platform === 'win32' ? 'junction' : 'dir');
      expect(await library.hasSymlink(join(linked, 'external.mdx'))).toBe(true);
      expect(await library.hasSymlink(join(target, 'external.mdx'))).toBe(false);
      await library.grantDeck(join(linked, 'external.mdx')).then(
        () => { throw new Error('Expected symlink rejection'); },
        error => expect((error as InstanceType<typeof library.LibraryError>).status).toBe(403),
      );
      await library.organizeLibrary(join(workspace, '.slides'), linked, join(workspace, '.slides', 'feature-tours')).then(
        () => { throw new Error('Expected storage symlink rejection'); },
        error => expect((error as InstanceType<typeof library.LibraryError>).status).toBe(403),
      );
      const granted = await library.grantDeck(join(target, 'external.mdx'));
      const canonicalFile = await realpath(join(target, 'external.mdx'));
      await library.grantDeck(canonicalFile).then(
        () => { throw new Error('Expected duplicate rejection'); },
        error => expect((error as InstanceType<typeof library.LibraryError>).status).toBe(409),
      );
      await library.removeDeck(granted.id);
    } finally {
      await rm(workspace, { recursive: true, force: true });
    }
  });

  test('duplicates, renames and deletes only the confirmed revision', async () => {
    const original = await library.openDeck(library.deckId('study.md'));
    const copy = await library.duplicateDeck(original.id, 'copy.md');
    expect(copy.text).toBe(original.text);
    await expect(library.duplicateDeck(original.id, 'copy.md')).rejects.toThrow();
    const renamed = await library.renameDeck(copy.id, 'renamed.md', copy.revision);
    expect(renamed.text).toBe(original.text);
    await expect(library.openDeck(copy.id)).rejects.toThrow();
    await expect(library.deleteDeck(renamed.id, 'outdated', true)).rejects.toThrow('Deck changed on disk');
    await expect(library.deleteDeck(renamed.id, renamed.revision, false)).rejects.toThrow('Confirmed revision required');
    expect(await library.deleteDeck(renamed.id, renamed.revision, true)).toEqual({ deleted: true });
    await expect(library.openDeck(renamed.id)).rejects.toThrow();
    expect((await library.openDeck(original.id)).text).toBe(original.text);
  });

  test('snapshots source revision; reveal/slide navigation reverses; public state excludes notes', async () => {
    const opened = await library.openDeck(library.deckId('study.md'));
    const talk = await session.createTalk(opened.id, opened.revision);
    const dispatch = (action: string, extra: Record<string, unknown> = {}) => session.event(talk, { action, sequence: talk.sequence, ...extra });
    expect(JSON.stringify(session.publicState(talk))).not.toContain('PRIVATE SECRET');
    dispatch('next'); expect([talk.slideId, talk.step]).toEqual(['root', 1]);
    dispatch('next'); expect([talk.slideId, talk.step]).toEqual(['child', 0]);
    dispatch('next'); expect([talk.slideId, talk.step]).toEqual(['end', 0]);
    dispatch('next'); expect(talk.slideId).toBe('end');
    dispatch('previous'); expect([talk.slideId, talk.step]).toEqual(['child', 0]);
    dispatch('previous'); expect([talk.slideId, talk.step]).toEqual(['root', 1]);
    dispatch('parent'); expect(talk.slideId).toBe('root');
    expect(() => session.event(talk, { action: 'next', sequence: 0 })).toThrow();
    await writeFile(join(library.presentationsRoot, 'study.md'), source.replace('Root', 'Changed'));
    expect(talk.deck.slides[0].title).toBe('Root');
    await expect(session.createTalk(opened.id, opened.revision)).rejects.toThrow();
    dispatch('stroke', { stroke: {
      slideId: talk.slideId, step: talk.step, tool: 'pen', color: '#ff00aa', width: 5,
      points: [{ x: 0.2, y: 0.3 }, { x: 0.4, y: 0.5 }]
    } });
    expect(() => session.endTalk(talk, false)).toThrow();
    session.endTalk(talk, true);
    expect(() => session.getTalk(talk.id)).toThrow();
    await writeFile(join(library.presentationsRoot, 'study.md'), source);
  });

  test('private API rejects forged host, origin, token, and malformed body', async () => {
    const { privateRouter } = await import('../src/host');
    const route = privateRouter(12345);
    const request = (path: string, headers: Record<string, string> = {}, method = 'GET', value?: unknown) =>
      new Request(`http://127.0.0.1:12345${path}`, {
        method, headers: { host: '127.0.0.1:12345', ...headers },
        body: value === undefined ? undefined : JSON.stringify(value)
      });
    expect((await route(request('/api/library'))).status).toBe(403);
    expect((await route(request('/api/bootstrap', { host: 'evil.test' }))).status).toBe(403);
    expect((await route(request('/api/bootstrap', { origin: 'http://evil.test' }))).status).toBe(403);
    const bootstrap = await (await route(request('/api/bootstrap'))).json();
    expect(typeof bootstrap.token).toBe('string');
    expect((await route(request('/api/compile', { 'X-Slides-Token': bootstrap.token, 'Content-Type': 'application/json' }, 'POST', { text: source }))).status).toBe(200);
    expect((await route(request('/api/compile', { 'X-Slides-Token': bootstrap.token }, 'POST', { text: source }))).status).toBe(415);
  });

  test('ending marked talk requires explicit discard over the private API', async () => {
    const { privateRouter } = await import('../src/host');
    const route = privateRouter(12345);
    const bootstrap = await (await route(new Request('http://127.0.0.1:12345/api/bootstrap',
      { headers: { host: '127.0.0.1:12345' } }))).json();
    const opened = await library.openDeck(library.deckId('study.md'));
    const talk = await session.createTalk(opened.id, opened.revision);
    const headers = { host: '127.0.0.1:12345', 'X-Slides-Token': bootstrap.token, 'Content-Type': 'application/json' };
    const end = (value: unknown) => route(new Request(`http://127.0.0.1:12345/api/sessions/${talk.id}`,
      { method: 'DELETE', headers, body: JSON.stringify(value) }));
    let ended = false;
    try {
      session.event(talk, { action: 'stroke', sequence: talk.sequence, stroke: {
        slideId: talk.slideId, step: 0, tool: 'pen', color: '#ff00aa', width: 5,
        points: [{ x: 0.1, y: 0.2 }, { x: 0.3, y: 0.4 }]
      } });
      expect((await end({})).status).toBe(409);
      expect((await end({ discardMarks: 'true' })).status).toBe(409);
      expect(session.getTalk(talk.id).marks).toHaveLength(1);
      expect((await end({ discardMarks: true })).status).toBe(200);
      ended = true;
      expect(() => session.getTalk(talk.id)).toThrow();
    } finally {
      if (!ended) session.endTalk(talk, true);
    }
  });

  test('audience links and LAN server expose only public assets and state', async () => {
    const address = session.shareOptions()[0];
    if (!address) throw new Error('LAN interface required for audience integration test');
    const opened = await library.openDeck(library.deckId('study.md'));
    const talk = await session.createTalk(opened.id, opened.revision);
    try {
      const share = session.startShare(talk, address, 49152, 49252);
      expect(share?.url).toBe(`http://${address}:${share?.port}/audience/#${talk.share?.key}`);
      const base = `http://${address}:${share?.port}`;
      const manifest = JSON.parse(await readFile(join(process.cwd(), 'build', 'audience-assets.json'), 'utf8')) as string[];
      expect(manifest).toContain('audience/index.html');
      expect(manifest).not.toContain('index.html');
      const audienceScript = manifest.find(asset => asset.includes('audience.astro_astro_type_script'));
      const ownerScript = (await readFile(join(process.cwd(), 'dist', 'index.html'), 'utf8'))
        .match(/src="\/(_astro\/index\.astro_astro_type_script[^"]+)"/)?.[1];
      expect(audienceScript).toBeDefined();
      expect(ownerScript).toBeDefined();
      expect(manifest).not.toContain(ownerScript!);
      const get = (path: string, key?: string) => fetch(`${base}${path}`, key ? { headers: { 'X-Slides-Public': key } } : {});
      expect((await get('/audience/')).status).toBe(200);
      const favicon = await get('/favicon.svg');
      expect(favicon.status).toBe(200);
      expect(favicon.headers.get('content-type')).toContain('image/svg+xml');
      expect((await get(`/${audienceScript}`)).status).toBe(200);
      expect((await get('/')).status).toBe(404);
      expect((await get(`/${ownerScript}`)).status).toBe(404);
      const manifestPath = join(process.cwd(), 'build', 'audience-assets.json');
      const originalManifest = await readFile(manifestPath, 'utf8');
      const rebuilt = '_astro/zz-rebuild-test.css';
      await writeFile(join(process.cwd(), 'dist', rebuilt), 'body{}');
      try {
        expect((await get(`/${rebuilt}`)).status).toBe(404);
        await writeFile(manifestPath, JSON.stringify([...manifest, rebuilt]));
        expect((await get(`/${rebuilt}`)).status).toBe(200);
      } finally {
        await writeFile(manifestPath, originalManifest);
        await rm(join(process.cwd(), 'dist', rebuilt), { force: true });
      }
      expect((await get('/api/bootstrap')).status).toBe(404);
      const image = await get('/api/sample-image');
      expect(image.status).toBe(200);
      expect(image.headers.get('content-type')).toBe('image/svg+xml');
      expect(image.headers.get('content-security-policy')).toContain('sandbox');
      expect((await get('/api/other.svg')).status).toBe(404);
      expect((await get('/state')).status).toBe(403);
      expect((await get('/state', 'wrong')).status).toBe(403);
      expect(session.privateState(talk).share?.viewers).toEqual([]);
      const state = await (await get('/state', talk.share!.key)).text();
      expect(session.privateState(talk).share?.viewers).toEqual([{ name: 'Guest', ip: address }]);
      const tab = 'a'.repeat(32);
      const named = await (await fetch(`${base}/state`, { headers: {
        'X-Slides-Public': talk.share!.key, 'X-Slides-Viewer': tab, 'X-Slides-Viewer-Name': encodeURIComponent('  Zoë\u0007 <b>  '),
      } })).json() as { viewers: unknown[] };
      expect(named.viewers).toEqual([{ name: 'Guest' }, { name: 'Zoë <b>' }]);
      expect(JSON.stringify(named)).not.toContain(address);
      expect(session.privateState(talk).share?.viewers).toEqual([{ name: 'Guest', ip: address }, { name: 'Zoë <b>', ip: address }]);
      expect(session.viewerName('%E0%A4%A')).toBe('Guest');
      expect(session.viewerName('x'.repeat(60))).toHaveLength(40);
      expect(session.activeViewers(talk.share!.viewers, Date.now() + 6000)).toEqual([]);
      expect(state).toContain('"sessionId"');
      expect(state).not.toContain('PRIVATE SECRET');
      expect(state).not.toContain(talk.localKey);
    } finally {
      session.endTalk(talk, true);
    }
  });

  test('serves authorized local deck assets across editor, presenter and LAN while isolating unreferenced files', async () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 20"><rect width="40" height="20" fill="#2563eb"/></svg>';
    const deckAssetsDir = join(library.presentationsRoot, 'assets');
    await mkdir(deckAssetsDir, { recursive: true });
    await writeFile(join(deckAssetsDir, 'diagram.svg'), svg);
    await writeFile(join(deckAssetsDir, 'secret.svg'), svg);
    await writeFile(join(deckAssetsDir, 'notes-only.svg'), svg);
    const deckText = `::slide{id="one"}
# Visuals
![Diagram](assets/diagram.svg)
\`\`\`markdown
![Ignored](assets/secret.svg)
\`\`\`
:::notes
![Notes](assets/notes-only.svg)
:::`;
    const compiled = compileDeck(deckText);
    expect(referencedAssets(compiled.deck!)).toEqual(['diagram.svg']);
    const created = await library.createDeck('asset-deck.mdx', deckText);
    const { privateRouter } = await import('../src/host');
    const route = privateRouter(12349);
    const headers = { host: '127.0.0.1:12349' };
    const { token } = await (await route(new Request('http://127.0.0.1:12349/api/bootstrap', { headers }))).json() as { token: string };
    const deckRes = await (await route(new Request(`http://127.0.0.1:12349/api/decks/${created.id}`, {
      headers: { ...headers, 'X-Slides-Token': token },
    }))).json() as { deck: { assetBase?: string } };
    expect(deckRes.deck.assetBase).toMatch(/^\/api\/deck-assets\//);
    const editorImg = await route(new Request(`http://127.0.0.1:12349${deckRes.deck.assetBase}/diagram.svg`, { headers }));
    expect(editorImg.status).toBe(200);
    expect(editorImg.headers.get('content-security-policy')).toContain('sandbox');
    expect((await route(new Request(`http://127.0.0.1:12349${deckRes.deck.assetBase}/diagram.svg`, {
      headers: { ...headers, 'sec-fetch-site': 'cross-site' },
    }))).status).toBe(403);
    expect((await route(new Request(`http://127.0.0.1:12349/api/deck-assets/wrong/${created.id}/diagram.svg`, { headers }))).status).toBe(403);

    const talk = await session.createTalk(created.id, created.revision);
    try {
      await rm(join(deckAssetsDir, 'diagram.svg'), { force: true });
      const pubImg = await route(new Request(`http://127.0.0.1:12349/api/public/${talk.id}/assets/${talk.assetToken}/diagram.svg`, { headers }));
      expect(pubImg.status).toBe(200);
      expect(await pubImg.text()).toBe(svg);
      expect((await route(new Request(`http://127.0.0.1:12349/api/public/${talk.id}/assets/${talk.assetToken}/secret.svg`, { headers }))).status).toBe(404);
      expect((await route(new Request(`http://127.0.0.1:12349/api/public/${talk.id}/assets/${talk.assetToken}/notes-only.svg`, { headers }))).status).toBe(404);
      expect((await route(new Request(`http://127.0.0.1:12349/api/public/${talk.id}/assets/wrong/diagram.svg`, { headers }))).status).toBe(403);
      const address = session.shareOptions()[0];
      if (address) {
        const share = session.startShare(talk, address, 49260, 49360);
        const lanBase = `http://${address}:${share?.port}`;
        expect((await fetch(`${lanBase}/assets/${talk.assetToken}/diagram.svg`)).status).toBe(200);
        expect((await fetch(`${lanBase}/assets/${talk.assetToken}/secret.svg`)).status).toBe(404);
        expect((await fetch(`${lanBase}/assets/wrong/diagram.svg`)).status).toBe(403);
      }
    } finally {
      session.endTalk(talk, true);
      await library.deleteDeck(created.id, created.revision, true);
      await rm(deckAssetsDir, { recursive: true, force: true });
    }
  });

  test('pushes real-time state, pointer coordinates, and session closure over SSE', async () => {
    const { privateRouter } = await import('../src/host');
    const route = privateRouter(12350);
    const headers = { host: '127.0.0.1:12350' };
    const { token } = await (await route(new Request('http://127.0.0.1:12350/api/bootstrap', { headers }))).json() as { token: string };
    const opened = await library.openDeck(library.deckId('study.md'));
    const talk = await session.createTalk(opened.id, opened.revision);
    let ended = false;
    const abort = new AbortController();
    try {
      expect((await route(new Request(`http://127.0.0.1:12350/api/public/${talk.id}/stream`, { headers }))).status).toBe(403);
      const streamRes = await route(new Request(`http://127.0.0.1:12350/api/public/${talk.id}/stream`, {
        headers: { ...headers, 'X-Slides-Public': talk.localKey },
        signal: abort.signal,
      }));
      expect(streamRes.status).toBe(200);
      expect(streamRes.headers.get('content-type')).toContain('text/event-stream');
      const reader = streamRes.body!.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      const nextEvent = async (): Promise<{ event: string; data: Record<string, unknown> }> => {
        while (true) {
          const boundary = buffer.indexOf('\n\n');
          if (boundary >= 0) {
            const block = buffer.slice(0, boundary);
            buffer = buffer.slice(boundary + 2);
            let eventName = 'message';
            let dataText = '';
            for (const line of block.split('\n')) {
              if (line.startsWith('event:')) eventName = line.slice(6).trim();
              else if (line.startsWith('data:')) dataText += line.slice(5).trimStart();
            }
            if (dataText) return { event: eventName, data: JSON.parse(dataText) as Record<string, unknown> };
          }
          const { done, value } = await reader.read();
          if (done) throw new Error('Unexpected stream EOF');
          buffer += decoder.decode(value, { stream: true });
        }
      };

      const initial = await nextEvent();
      expect(initial.event).toBe('state');
      expect(initial.data.slideId).toBe('root');
      expect(initial.data.step).toBe(0);

      const badPointer = await route(new Request(`http://127.0.0.1:12350/api/sessions/${talk.id}/pointer`, {
        method: 'POST',
        headers: { ...headers, 'X-Slides-Token': token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ pointer: { x: 1.5, y: 0.2 } }),
      }));
      expect(badPointer.status).toBe(400);

      const okPointer = await route(new Request(`http://127.0.0.1:12350/api/sessions/${talk.id}/pointer`, {
        method: 'POST',
        headers: { ...headers, 'X-Slides-Token': token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ pointer: { x: 0.4, y: 0.6 } }),
      }));
      expect(okPointer.status).toBe(200);
      expect(await nextEvent()).toEqual({ event: 'pointer', data: { pointer: { x: 0.4, y: 0.6 } } });

      session.event(talk, { action: 'next', sequence: talk.sequence });
      const advanced = await nextEvent();
      expect(advanced.event).toBe('state');
      expect(advanced.data.step).toBe(1);
      expect((advanced.data.overlay as { laser: unknown }).laser).toBeNull();

      session.endTalk(talk, true);
      ended = true;
      expect(await nextEvent()).toEqual({ event: 'ended', data: { ended: true } });
    } finally {
      abort.abort();
      if (!ended) session.endTalk(talk, true);
    }
  });

  test('exports standalone HTML and PDF without notes leakage and reports missing browser for PDF', async () => {
    const { privateRouter } = await import('../src/host');
    const route = privateRouter(12351);
    const headers = { host: '127.0.0.1:12351' };
    const { token } = await (await route(new Request('http://127.0.0.1:12351/api/bootstrap', { headers }))).json() as { token: string };
    const studyId = library.deckId('study.md');

    const htmlRes = await route(new Request(`http://127.0.0.1:12351/api/decks/${studyId}/export`, {
      method: 'POST',
      headers: { ...headers, 'X-Slides-Token': token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ format: 'html', revealMode: 'steps' }),
    }));
    expect(htmlRes.status).toBe(200);
    expect(htmlRes.headers.get('content-disposition')).toContain('Journey.html');
    const html = await htmlRes.text();
    expect(html).toContain('class="export-slide"');
    expect((html.match(/class="export-slide"/g) ?? []).length).toBe(4);
    expect(html).not.toContain('PRIVATE SECRET');

    const prevChromium = process.env.SLIDES_CHROMIUM_PATH;
    process.env.SLIDES_CHROMIUM_PATH = 'none';
    try {
      const noBrowserPdf = await route(new Request(`http://127.0.0.1:12351/api/decks/${studyId}/export`, {
        method: 'POST',
        headers: { ...headers, 'X-Slides-Token': token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ format: 'pdf' }),
      }));
      expect(noBrowserPdf.status).toBe(503);
      const fallbackHtml = await route(new Request(`http://127.0.0.1:12351/api/decks/${studyId}/export`, {
        method: 'POST',
        headers: { ...headers, 'X-Slides-Token': token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ format: 'html' }),
      }));
      expect(fallbackHtml.status).toBe(200);
      expect(await fallbackHtml.text()).not.toContain('PRIVATE SECRET');
    } finally {
      if (prevChromium === undefined) delete process.env.SLIDES_CHROMIUM_PATH;
      else process.env.SLIDES_CHROMIUM_PATH = prevChromium;
    }
  }, 20_000);
});
