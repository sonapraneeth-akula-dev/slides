import { parseDataAssetReference } from './sample-image-reference';

export interface ChartLine {
  x?: string | number;
  y?: number;
  label?: string;
  labelPos?: 'start' | 'middle' | 'end';
  color?: string;
  style?: 'solid' | 'dashed' | 'dotted';
}

export interface ChartZone {
  xMin?: string;
  xMax?: string;
  yMin?: number;
  yMax?: number;
  label?: string;
  color?: string;
}

export interface ChartAnnotation {
  x: string | number;
  y: number;
  seriesIndex?: number;
  text: string;
  tone?: 'red' | 'amber' | 'green' | 'blue' | 'teal' | 'muted';
  arrow?: boolean;
  dx?: number;
  dy?: number;
}

export const chartTypes = [
  'line', 'bar', 'stacked-bar', 'combo', 'area', 'scatter', 'pie', 'donut',
  'histogram', 'boxplot', 'heatmap', 'waterfall', 'funnel', 'radar', 'treemap',
] as const;

export type ChartType = typeof chartTypes[number];

export type ChartPointValue =
  | number
  | null
  | [number, number]
  | [number, number, number]
  | [number, number, number, number, number];

export interface ChartSeries {
  name: string;
  data: ChartPointValue[];
  color?: string;
  style?: 'solid' | 'dashed' | 'dotted';
  area?: boolean;
  stack?: boolean | string;
  chartType?: 'bar' | 'line' | 'area';
  yAxisIndex?: 0 | 1;
  connectNulls?: boolean;
  symbolSize?: number;
  pointColors?: Array<string | null>;
  ghostPoints?: boolean[];
}

export interface ChartData {
  type: ChartType;
  labels: string[];
  yLabels?: string[];
  series: ChartSeries[];
  unit?: string;
  x?: string;
  y?: string;
  y2?: string;
  yMax?: number;
  y2Max?: number;
  bins?: number;
  stack?: boolean;
  totals?: boolean[];
  parents?: Array<string | null>;
  radarMax?: number | number[];
  showValues?: boolean;
  valueSuffix?: string;
  lines?: ChartLine[];
  zones?: ChartZone[];
  annotations?: ChartAnnotation[];
}

const hexColor = /^#[\da-fA-F]{6}$/;
const lineStyles = new Set(['solid', 'dashed', 'dotted']);
const annotationTones = new Set(['red', 'amber', 'green', 'blue', 'teal', 'muted']);
const mermaidHeader = /^(?:flowchart\s+(?:TB|TD|BT|RL|LR)|sequenceDiagram|classDiagram|stateDiagram(?:-v2)?|erDiagram)\s*$/;

export function safeMermaid(source: string): boolean {
  return source.length <= 4000 && source.split('\n').length <= 100 &&
    mermaidHeader.test(source.trim().split('\n')[0]) &&
    !/(?:%%\{|<|>|&|click\b|href\b|linkStyle\b|style\b|classDef\b|script\b|https?:|javascript:|data:)/i.test(
      source.replace(/-->|--\|/g, '').replace(/->>/g, ''),
    );
}

function finiteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function computeHistogramBins(values: readonly number[], requestedBins = 6): { labels: string[]; counts: number[] } {
  const binCount = Math.max(2, Math.min(30, Math.floor(requestedBins)));
  const min = Math.min(...values);
  const max = Math.max(...values);
  if (min === max) {
    return { labels: [`${min}`], counts: [values.length] };
  }
  const step = (max - min) / binCount;
  const counts = Array.from({ length: binCount }, () => 0);
  const fmt = (n: number): string => (Number.isInteger(n) ? String(n) : n.toFixed(1).replace(/\.0$/, ''));
  const labels = Array.from({ length: binCount }, (_, idx) => `${fmt(min + idx * step)}–${fmt(min + (idx + 1) * step)}`);
  for (const val of values) {
    const idx = Math.min(binCount - 1, Math.max(0, Math.floor((val - min) / step)));
    counts[idx]++;
  }
  return { labels, counts };
}

export interface LinkedChartSpec {
  readonly srcRel: string;
  readonly rawSpec: Record<string, unknown>;
}

export function parseChartLinkedAsset(source: string): string | null {
  if (!source || source.length > 20_000) return null;
  try {
    const parsed: unknown = JSON.parse(source);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const src = (parsed as Record<string, unknown>).src;
    return typeof src === 'string' ? parseDataAssetReference(src) : null;
  } catch {
    return null;
  }
}

export function parseChartOrLinkedSpec(
  source: string,
): { readonly kind: 'inline'; readonly chart: ChartData } | { readonly kind: 'linked'; readonly linked: LinkedChartSpec } {
  if (source.length > 20000) throw new Error('Chart exceeds size limit.');
  const input: unknown = JSON.parse(source);
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Chart must be an object.');
  const raw = input as Record<string, unknown>;
  if (raw.src !== undefined) {
    const srcRel = typeof raw.src === 'string' ? parseDataAssetReference(raw.src) : null;
    if (!srcRel) throw new Error('Chart src must be a relative assets/<path>.csv or .json file.');
    const allowedWithSrc = [
      'type', 'src', 'labelColumn', 'seriesColumns', 'labels', 'yLabels', 'series',
      'unit', 'x', 'y', 'y2', 'yMax', 'y2Max', 'bins', 'stack', 'totals', 'parents',
      'radarMax', 'showValues', 'valueSuffix', 'lines', 'zones', 'annotations',
    ];
    if (Object.keys(raw).some(k => !allowedWithSrc.includes(k))) throw new Error('Unsupported chart option.');
    if (!chartTypes.includes(String(raw.type) as ChartType)) throw new Error('Unsupported chart type.');
    if (raw.labelColumn !== undefined && (typeof raw.labelColumn !== 'string' || !raw.labelColumn.trim() || raw.labelColumn.length > 100)) {
      throw new Error('Chart labelColumn must be short text.');
    }
    if (raw.seriesColumns !== undefined && (
      !Array.isArray(raw.seriesColumns) || !raw.seriesColumns.length || raw.seriesColumns.length > 6 ||
      !raw.seriesColumns.every(col => typeof col === 'string' && col.trim().length > 0 && col.length <= 100)
    )) {
      throw new Error('Chart seriesColumns must be 1–6 column names.');
    }
    if (raw.labels === undefined || raw.series === undefined) {
      return { kind: 'linked', linked: { srcRel, rawSpec: raw } };
    }
  }
  const stripped = { ...raw };
  delete stripped.src;
  delete stripped.labelColumn;
  delete stripped.seriesColumns;
  return { kind: 'inline', chart: parseChart(JSON.stringify(stripped)) };
}

export function parseChart(source: string): ChartData {
  if (source.length > 20000) throw new Error('Chart exceeds size limit.');
  const input: unknown = JSON.parse(source);
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Chart must be an object.');
  const chart = { ...(input as Record<string, unknown>) };
  const allowed = [
    'type', 'labels', 'yLabels', 'series', 'unit', 'x', 'y', 'y2', 'yMax', 'y2Max',
    'bins', 'stack', 'totals', 'parents', 'radarMax', 'showValues', 'valueSuffix', 'lines', 'zones', 'annotations',
  ];
  if (Object.keys(chart).some(key => !allowed.includes(key))) throw new Error('Unsupported chart option.');
  if (!chartTypes.includes(String(chart.type) as ChartType)) {
    throw new Error('Unsupported chart type.');
  }
  const type = chart.type as ChartType;
  const rawLabels = chart.labels;
  const series = chart.series;
  if (!Array.isArray(rawLabels) || rawLabels.length > 120 ||
    !rawLabels.every((label): label is string => typeof label === 'string' && label.length <= 100)) {
    throw new Error('Chart labels must be short text (up to 120).');
  }
  let labels: string[] = rawLabels;
  const singleSeriesTypes = new Set<ChartType>(['heatmap', 'waterfall', 'funnel', 'treemap']);
  const maxSeries = singleSeriesTypes.has(type) ? 1 : 6;
  if (!Array.isArray(series) || !series.length || series.length > maxSeries) {
    throw new Error(`Chart needs 1–${maxSeries} series.`);
  }
  if (type === 'heatmap') {
    if (!Array.isArray(chart.yLabels) || !chart.yLabels.length || chart.yLabels.length > 60 ||
        !chart.yLabels.every(label => typeof label === 'string' && label.length <= 100)) {
      throw new Error('Heatmap requires yLabels (1–60 short strings).');
    }
  } else if (chart.yLabels !== undefined) {
    throw new Error('yLabels is only supported for heatmap charts.');
  }
  if (chart.bins !== undefined && (type !== 'histogram' || !Number.isInteger(chart.bins) || Number(chart.bins) < 2 || Number(chart.bins) > 30)) {
    throw new Error('Chart bins must be an integer between 2 and 30 for histogram charts.');
  }
  if (chart.stack !== undefined && typeof chart.stack !== 'boolean') {
    throw new Error('Chart stack must be boolean.');
  }
  const allowedSeriesKeys = new Set([
    'name', 'data', 'color', 'style', 'area', 'stack', 'chartType', 'yAxisIndex',
    'connectNulls', 'symbolSize', 'pointColors', 'ghostPoints',
  ]);
  const maxDataLen = type === 'heatmap' || (type === 'histogram' && labels.length === 0) ? 500 : 120;
  if (!series.every(item => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
    const s = item as Record<string, unknown>;
    if (Object.keys(s).some(key => !allowedSeriesKeys.has(key))) return false;
    if (typeof s.name !== 'string' || s.name.length > 100 || !Array.isArray(s.data) || !s.data.length || s.data.length > maxDataLen) return false;
    if (s.color !== undefined && (typeof s.color !== 'string' || !hexColor.test(s.color))) return false;
    if (s.style !== undefined && !lineStyles.has(String(s.style))) return false;
    if (s.area !== undefined && typeof s.area !== 'boolean') return false;
    if (s.stack !== undefined && typeof s.stack !== 'boolean' && (typeof s.stack !== 'string' || !s.stack.trim() || s.stack.length > 40)) return false;
    if (s.chartType !== undefined && !['bar', 'line', 'area'].includes(String(s.chartType))) return false;
    if (s.yAxisIndex !== undefined && s.yAxisIndex !== 0 && s.yAxisIndex !== 1) return false;
    if (s.connectNulls !== undefined && typeof s.connectNulls !== 'boolean') return false;
    if (s.symbolSize !== undefined && (!finiteNumber(s.symbolSize) || s.symbolSize < 0 || s.symbolSize > 24)) return false;
    if (s.pointColors !== undefined && (!Array.isArray(s.pointColors) || s.pointColors.length !== s.data.length ||
        !s.pointColors.every(c => c === null || (typeof c === 'string' && hexColor.test(c))))) return false;
    if (s.ghostPoints !== undefined && (!Array.isArray(s.ghostPoints) || s.ghostPoints.length !== s.data.length ||
        !s.ghostPoints.every(g => typeof g === 'boolean'))) return false;
    if (type === 'scatter') {
      return s.data.every((point: unknown) => Array.isArray(point) && point.length === 2 && point.every(finiteNumber));
    }
    if (type === 'boxplot') {
      return s.data.every((pt: unknown) =>
        Array.isArray(pt) && pt.length === 5 && pt.every(finiteNumber) &&
        pt[0] <= pt[1] && pt[1] <= pt[2] && pt[2] <= pt[3] && pt[3] <= pt[4],
      );
    }
    if (type === 'heatmap') {
      const yLen = (chart.yLabels as string[]).length;
      return labels.length > 0 && s.data.every((pt: unknown) =>
        Array.isArray(pt) && pt.length === 3 &&
        Number.isInteger(pt[0]) && pt[0] >= 0 && pt[0] < labels.length &&
        Number.isInteger(pt[1]) && pt[1] >= 0 && pt[1] < yLen &&
        finiteNumber(pt[2]),
      );
    }
    if (type === 'histogram' && labels.length === 0) {
      return s.data.length >= 2 && s.data.every(finiteNumber);
    }
    if (type === 'waterfall' || type === 'radar') {
      return s.data.every(finiteNumber);
    }
    if (type === 'funnel' || type === 'treemap') {
      return s.data.every((v: unknown) => finiteNumber(v) && v >= 0);
    }
    return s.data.some(finiteNumber) && s.data.every((v: unknown) => v === null || finiteNumber(v));
  })) {
    throw new Error('Chart series must contain valid numbers and styling options.');
  }
  let normalizedSeries = series as ChartSeries[];
  if (type === 'histogram' && labels.length === 0) {
    if (normalizedSeries.length !== 1) throw new Error('Raw-sample histogram requires a single series.');
    const binned = computeHistogramBins(normalizedSeries[0].data as number[], typeof chart.bins === 'number' ? chart.bins : 6);
    labels = binned.labels;
    normalizedSeries = [{ ...normalizedSeries[0], data: binned.counts }];
    chart.labels = labels;
    chart.series = normalizedSeries;
  }
  if (type === 'radar' && (labels.length < 3 || labels.length > 16)) {
    throw new Error('Radar chart requires 3–16 indicator labels.');
  }
  if (type === 'waterfall' && labels.length < 2) {
    throw new Error('Waterfall chart requires at least 2 labels.');
  }
  if (type !== 'scatter' && type !== 'heatmap' && normalizedSeries.some(item => item.data.length !== labels.length)) {
    throw new Error('Each series must match the label count.');
  }
  if (chart.totals !== undefined) {
    if (type !== 'waterfall' || !Array.isArray(chart.totals) || chart.totals.length !== labels.length ||
        !chart.totals.every(t => typeof t === 'boolean')) {
      throw new Error('Waterfall totals must be a boolean array matching labels.');
    }
  }
  if (chart.parents !== undefined) {
    if (type !== 'treemap' || !Array.isArray(chart.parents) || chart.parents.length !== labels.length ||
        !chart.parents.every(p => p === null || (typeof p === 'string' && p.trim().length <= 60))) {
      throw new Error('Treemap parents must match labels length with string or null entries.');
    }
  }
  if (chart.radarMax !== undefined) {
    const okScalar = finiteNumber(chart.radarMax) && chart.radarMax > 0;
    const okArray = Array.isArray(chart.radarMax) && chart.radarMax.length === labels.length &&
      chart.radarMax.every(v => finiteNumber(v) && v > 0);
    if (type !== 'radar' || (!okScalar && !okArray)) {
      throw new Error('Radar radarMax must be a positive number or positive array matching labels.');
    }
  }
  for (const key of ['unit', 'x', 'y', 'y2'] as const) {
    if (chart[key] !== undefined && (typeof chart[key] !== 'string' || chart[key].length > 100)) {
      throw new Error(`Chart ${key} must be short text.`);
    }
  }
  for (const maxKey of ['yMax', 'y2Max'] as const) {
    if (chart[maxKey] !== undefined && (!finiteNumber(chart[maxKey]) || Number(chart[maxKey]) <= 0)) {
      throw new Error(`Chart ${maxKey} must be a positive number.`);
    }
  }
  if (chart.showValues !== undefined && typeof chart.showValues !== 'boolean') {
    throw new Error('Chart showValues must be boolean.');
  }
  if (chart.valueSuffix !== undefined && (typeof chart.valueSuffix !== 'string' || chart.valueSuffix.length > 12 || /[{<>}]/.test(chart.valueSuffix))) {
    throw new Error('Chart valueSuffix must be short plain text.');
  }
  if (chart.lines !== undefined) {
    if (!Array.isArray(chart.lines) || chart.lines.length > 12 || !chart.lines.every(raw => {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
      const line = raw as Record<string, unknown>;
      if (Object.keys(line).some(k => !['x', 'y', 'label', 'labelPos', 'color', 'style'].includes(k))) return false;
      const hasX = typeof line.x === 'string' || finiteNumber(line.x);
      const hasY = finiteNumber(line.y);
      if (hasX === hasY) return false;
      if (line.label !== undefined && (typeof line.label !== 'string' || line.label.length > 80)) return false;
      if (line.labelPos !== undefined && !['start', 'middle', 'end'].includes(String(line.labelPos))) return false;
      if (line.color !== undefined && (typeof line.color !== 'string' || !hexColor.test(line.color))) return false;
      if (line.style !== undefined && !lineStyles.has(String(line.style))) return false;
      return true;
    })) throw new Error('Chart lines must specify x or y with optional label, color, and style.');
  }
  if (chart.zones !== undefined) {
    if (!Array.isArray(chart.zones) || chart.zones.length > 8 || !chart.zones.every(raw => {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
      const zone = raw as Record<string, unknown>;
      if (Object.keys(zone).some(k => !['xMin', 'xMax', 'yMin', 'yMax', 'label', 'color'].includes(k))) return false;
      if (zone.xMin !== undefined && typeof zone.xMin !== 'string') return false;
      if (zone.xMax !== undefined && typeof zone.xMax !== 'string') return false;
      if (zone.yMin !== undefined && !finiteNumber(zone.yMin)) return false;
      if (zone.yMax !== undefined && !finiteNumber(zone.yMax)) return false;
      if (zone.label !== undefined && (typeof zone.label !== 'string' || zone.label.length > 80)) return false;
      if (zone.color !== undefined && (typeof zone.color !== 'string' || !hexColor.test(zone.color))) return false;
      return zone.yMin !== undefined || zone.yMax !== undefined || zone.xMin !== undefined || zone.xMax !== undefined;
    })) throw new Error('Chart zones must specify valid bounds.');
  }
  if (chart.annotations !== undefined) {
    if (!Array.isArray(chart.annotations) || chart.annotations.length > 12 || !chart.annotations.every(raw => {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
      const ann = raw as Record<string, unknown>;
      if (Object.keys(ann).some(k => !['x', 'y', 'seriesIndex', 'text', 'tone', 'arrow', 'dx', 'dy'].includes(k))) return false;
      if (!(typeof ann.x === 'string' || finiteNumber(ann.x)) || !finiteNumber(ann.y)) return false;
      if (ann.seriesIndex !== undefined && (!Number.isInteger(ann.seriesIndex) || Number(ann.seriesIndex) < 0 || Number(ann.seriesIndex) >= series.length)) return false;
      if (typeof ann.text !== 'string' || !ann.text.trim() || ann.text.length > 100) return false;
      if (ann.tone !== undefined && !annotationTones.has(String(ann.tone))) return false;
      if (ann.arrow !== undefined && typeof ann.arrow !== 'boolean') return false;
      if (ann.dx !== undefined && !finiteNumber(ann.dx)) return false;
      if (ann.dy !== undefined && !finiteNumber(ann.dy)) return false;
      return true;
    })) throw new Error('Chart annotations must specify x, y, and text.');
  }
  return chart as unknown as ChartData;
}
