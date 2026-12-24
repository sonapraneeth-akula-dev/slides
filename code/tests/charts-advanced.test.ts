import { describe, expect, test } from 'bun:test';
import { formatChartPointAnnouncement, resolveChartThemeColors } from '../src/a11y';
import { buildChartAccessibleRows, buildEChartsOption, buildTreemapData, computeWaterfallSeries } from '../src/chart-options';
import { computeHistogramBins, parseChart } from '../src/fence-validation';

const advancedSpecs: ReadonlyArray<{ name: string; json: Record<string, unknown> }> = [
  {
    name: 'stacked-bar',
    json: {
      type: 'stacked-bar',
      labels: ['Q1', 'Q2', 'Q3'],
      series: [
        { name: 'Compute', data: [40, 50, 60] },
        { name: 'Storage', data: [20, 25, 30] },
      ],
    },
  },
  {
    name: 'combo (dual-axis)',
    json: {
      type: 'combo',
      labels: ['Jan', 'Feb', 'Mar'],
      y: 'Requests (k)',
      y2: 'Error %',
      series: [
        { name: 'Requests', chartType: 'bar', data: [120, 150, 180] },
        { name: 'Errors', chartType: 'line', yAxisIndex: 1, data: [1.2, 0.8, 0.4] },
      ],
    },
  },
  {
    name: 'histogram (auto-binned raw samples)',
    json: {
      type: 'histogram',
      labels: [],
      bins: 4,
      series: [{ name: 'Latency ms', data: [10, 12, 15, 18, 22, 25, 35, 50] }],
    },
  },
  {
    name: 'boxplot',
    json: {
      type: 'boxplot',
      labels: ['Node A', 'Node B'],
      series: [{ name: 'p50/p99', data: [[10, 15, 20, 28, 40], [12, 18, 24, 30, 48]] }],
    },
  },
  {
    name: 'heatmap',
    json: {
      type: 'heatmap',
      labels: ['Mon', 'Tue'],
      yLabels: ['00:00', '12:00'],
      series: [{ name: 'CPU %', data: [[0, 0, 22], [0, 1, 78], [1, 0, 19], [1, 1, 84]] }],
    },
  },
  {
    name: 'waterfall',
    json: {
      type: 'waterfall',
      labels: ['Baseline', 'Caching', 'Compression', 'Final'],
      totals: [true, false, false, true],
      series: [{ name: 'Latency ms', data: [120, -35, -15, 0] }],
    },
  },
  {
    name: 'funnel',
    json: {
      type: 'funnel',
      labels: ['Visits', 'Signups', 'Active'],
      series: [{ name: 'Conversion', data: [1000, 320, 140] }],
    },
  },
  {
    name: 'radar',
    json: {
      type: 'radar',
      labels: ['Throughput', 'Latency', 'Cost', 'Durability'],
      radarMax: 100,
      series: [{ name: 'v2 Engine', area: true, data: [90, 85, 78, 95] }],
    },
  },
  {
    name: 'treemap',
    json: {
      type: 'treemap',
      labels: ['Postgres', 'Redis', 'Worker', 'Gateway'],
      parents: ['Storage', 'Storage', 'Compute', 'Compute'],
      series: [{ name: 'Memory MB', data: [4096, 1024, 2048, 512] }],
    },
  },
];

describe('Advanced ECharts Suite (B-08)', () => {
  test.each(advancedSpecs)('parses, builds ECharts option, and generates accessible table for $name', ({ json }) => {
    const parsed = parseChart(JSON.stringify(json));
    const colors = resolveChartThemeColors(false);
    const option = buildEChartsOption(parsed, colors, 640, false);
    expect(Array.isArray(option.series)).toBe(true);
    const table = buildChartAccessibleRows(parsed);
    expect(table.headers.length).toBeGreaterThanOrEqual(2);
    expect(table.rows.length).toBeGreaterThanOrEqual(2);
    expect(formatChartPointAnnouncement(parsed, 0).length).toBeGreaterThan(5);
  });

  test('computes waterfall running bases, histogram bins, and grouped treemap hierarchy accurately', () => {
    const wf = computeWaterfallSeries([100, 30, -45, 0], [true, false, false, true]);
    expect(wf).toEqual({
      base: [0, 100, 85, 0],
      positive: ['-', 30, '-', '-'],
      negative: ['-', '-', 45, '-'],
      total: [100, '-', '-', 85],
    });

    const hist = computeHistogramBins([0, 5, 10, 15, 20], 2);
    expect(hist.labels).toEqual(['0–10', '10–20']);
    expect(hist.counts).toEqual([2, 3]);

    const tree = buildTreemapData(['A', 'B', 'C'], [10, 20, 30], ['Group1', 'Group1', null]);
    expect(tree).toEqual([
      { name: 'C', value: 30 },
      { name: 'Group1', children: [{ name: 'A', value: 10 }, { name: 'B', value: 20 }] },
    ]);
  });

  test('rejects unordered boxplot tuples and out-of-bounds heatmap coordinates', () => {
    expect(() => parseChart(JSON.stringify({
      type: 'boxplot',
      labels: ['A'],
      series: [{ name: 'Bad', data: [[10, 30, 20, 40, 50]] }],
    }))).toThrow('Chart series must contain valid numbers');

    expect(() => parseChart(JSON.stringify({
      type: 'heatmap',
      labels: ['Mon'],
      yLabels: ['AM'],
      series: [{ name: 'Bad', data: [[5, 0, 10]] }],
    }))).toThrow('Chart series must contain valid numbers');
  });
});
