import { afterAll, beforeAll, expect, test } from 'bun:test';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveChartThemeColors } from '../src/a11y';
import { pdfLayouts } from '../src/handouts';
import { masterSamples } from '../src/master-samples';
import { catalogNames } from '../src/runtime-data';
import { themeNames, themePresets } from '../src/slide-options';
import { builtInTemplates, renderStarterTemplate, type BuiltInTemplateId } from '../src/templates';

const dir = mkdtempSync(join(tmpdir(), 'slides-data-'));
const previous = process.env.SLIDES_DATA_DIR;
let tick = 0;

function edit(name: string, change: (json: Record<string, unknown>) => void): void {
  const file = join(dir, `${name}.json`);
  const json = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
  change(json);
  writeFileSync(file, JSON.stringify(json));
  const when = new Date(Date.now() + ++tick * 5000);
  utimesSync(file, when, when);
}

beforeAll(() => {
  for (const name of catalogNames) copyFileSync(join(import.meta.dir, '..', 'src', 'data', `${name}.json`), join(dir, `${name}.json`));
  process.env.SLIDES_DATA_DIR = dir;
});
afterAll(() => {
  if (previous === undefined) delete process.env.SLIDES_DATA_DIR;
  else process.env.SLIDES_DATA_DIR = previous;
  rmSync(dir, { recursive: true, force: true });
});

test('edited JSON on disk is visible without rebuild', () => {
  edit('templates', (json) => { json.brand = { label: 'Brand', lines: ['---', 'title: {{jsonTitle}}', '---', 'Hello {{title}}'] }; });
  expect(builtInTemplates.map((t) => t.id)).toContain('brand');
  expect(renderStarterTemplate('brand' as BuiltInTemplateId, 'X')).toContain('Hello X');

  edit('slide-options', (json) => {
    (json.themes as Record<string, unknown>).neon = { surface: '#000', text: '#fff', accent: '#0f0', muted: '#888', dark: true };
    (json.chartPalettes as { dark: { text: string } }).dark.text = '#123456';
  });
  expect(themeNames).toContain('neon' as never);
  expect(themePresets['neon' as keyof typeof themePresets].accent).toBe('#0f0');
  expect(resolveChartThemeColors(true).text).toBe('#123456');

  edit('handout-layouts', (json) => { json.extra = { ...(json.slides as object), label: 'Extra' }; });
  expect(pdfLayouts).toContain('extra' as never);

  edit('master-samples', (json) => { (json as unknown as unknown[]).pop(); });
  const before = masterSamples.length;
  edit('master-samples', (json) => { (json as unknown as unknown[]).pop(); });
  expect(masterSamples.length).toBe(before - 1);
});

test('host serves live catalog with ETag and 304', async () => {
  const { privateRouter } = await import('../src/host');
  const route = privateRouter(12347);
  const get = (headers: Record<string, string> = {}) =>
    route(new Request('http://127.0.0.1:12347/data/slides-catalog.json', { headers: { host: '127.0.0.1:12347', ...headers } }));
  edit('templates', (json) => { json.second = { label: 'Second', lines: ['x'] }; });
  const first = await get();
  expect(first.status).toBe(200);
  expect(first.headers.get('cache-control')).toBe('no-cache');
  const body = await first.json() as { templates: Record<string, unknown> };
  expect(Object.keys(body.templates)).toContain('second');
  const etag = first.headers.get('etag')!;
  expect((await get({ 'if-none-match': etag })).status).toBe(304);
  edit('templates', (json) => { delete json.second; });
  const third = await get({ 'if-none-match': etag });
  expect(third.status).toBe(200);
  expect(third.headers.get('etag')).not.toBe(etag);
});
