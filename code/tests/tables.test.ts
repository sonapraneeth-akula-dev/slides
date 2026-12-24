import { describe, expect, test } from 'bun:test';
import { compileDeck } from '../src/deck';
import { lintDeck } from '../src/lint';
import { parseCellSpanDirective, parseTableFence, renderTableFenceHtml } from '../src/table-fence';

describe('rich presentation tables, cell spans, <Table> wrapper, and CSV fences', () => {
  test('parses quoted CSV, alignments, variants, tones, and colspan/rowspan directives into escaped HTML', () => {
    const csv = [
      '"{colspan=2} Latency (ms)",{~},Throughput',
      '"{rowspan=2} Tier 1",12,"4,200 req/s"',
      '{~},18,"3,950 req/s"',
    ].join('\n');

    const parsed = parseTableFence(csv, 'table title="Q4 Service SLA" variant="compact" tone="teal" align="left,right,right"');
    const html = renderTableFenceHtml(parsed);
    expect(html).toContain('data-variant="compact"');
    expect(html).toContain('data-tone="teal"');
    expect(html).toContain('<caption class="table-caption">Q4 Service SLA</caption>');
    expect(html).toContain('<th colspan="2" data-align="left">Latency (ms)</th>');
    expect(html).toContain('<th data-align="right">Throughput</th>');
    expect(html).toContain('<td rowspan="2" data-align="left">Tier 1</td>');
    expect(html).toContain('<td data-align="right">4,200 req/s</td>');
  });

  test('preserves comparison operators like > 99.9% and exponents like x^2 without false-positive spans', () => {
    expect(parseCellSpanDirective('> 99.95% SLA')).toEqual({
      text: '> 99.95% SLA',
      colspan: 1,
      rowspan: 1,
      skip: false,
    });
    expect(parseCellSpanDirective('{colspan=3 rowspan=2} Merged')).toEqual({
      text: 'Merged',
      colspan: 3,
      rowspan: 2,
      skip: false,
    });
  });

  test('compiles <Table> static component and lints invalid CSV fences with TABLE_INVALID', async () => {
    const validSource = [
      '::slide{id="s1"}',
      '# Metrics',
      '',
      '<Table variant="compact" tone="blue" caption="Summary">',
      '| Tier | p99 |',
      '| :--- | ---: |',
      '| Edge | 4ms |',
      '</Table>',
    ].join('\n');

    const validLint = await lintDeck(validSource);
    expect(compileDeck(validSource).diagnostics).toEqual([]);
    expect(validLint.diagnostics).toEqual([]);

    const badSource = [
      '::slide{id="s1"}',
      '# Broken Table',
      '```table variant="unknown"',
      'A,B',
      '```',
    ].join('\n');

    const badLint = await lintDeck(badSource);
    expect(badLint.diagnostics.some(d => d.code === 'TABLE_INVALID')).toBe(true);
  });
});
