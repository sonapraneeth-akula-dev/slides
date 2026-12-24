import type { ChartData } from './fence-validation';

export interface ChartThemeColors {
  readonly text: string;
  readonly muted: string;
  readonly axisLine: string;
  readonly splitLine: string;
}

const LIGHT_CHART_COLORS: ChartThemeColors = {
  text: '#0f172a',
  muted: '#475569',
  axisLine: '#94a3b8',
  splitLine: '#e2e8f0',
};

const DARK_CHART_COLORS: ChartThemeColors = {
  text: '#f1f5f9',
  muted: '#cbd5e1',
  axisLine: '#64748b',
  splitLine: '#334155',
};

export function resolveChartThemeColors(isDark: boolean): ChartThemeColors {
  return isDark ? DARK_CHART_COLORS : LIGHT_CHART_COLORS;
}

export function chartPointCount(chart: ChartData): number {
  if (chart.type === 'scatter') {
    return Math.max(0, ...chart.series.map(series => series.data.length));
  }
  return chart.labels.length;
}

export function formatChartPointAnnouncement(chart: ChartData, index: number): string {
  const total = chartPointCount(chart);
  if (total === 0 || index < 0 || index >= total) {
    return '';
  }
  const suffix = chart.valueSuffix ?? (chart.unit ? ` ${chart.unit}` : '');
  const label = chart.labels[index] ?? `Point ${index + 1}`;
  const readings = chart.series.map(series => {
    const raw = series.data[index];
    if (raw === null || raw === undefined) {
      return `${series.name}: no value`;
    }
    if (Array.isArray(raw)) {
      return `${series.name}: (${raw[0]}, ${raw[1]})`;
    }
    return `${series.name}: ${raw}${suffix}`;
  });
  return `${index + 1} of ${total}, ${label} — ${readings.join('; ')}`;
}

export function metadataAriaLabel(kind: string): string {
  switch (kind) {
    case 'slideNumber':
      return 'Slide position';
    case 'deckTitle':
      return 'Presentation title';
    case 'slideTitle':
      return 'Slide title';
    case 'footer':
      return 'Slide footer';
    case 'logo':
      return 'Brand mark';
    default:
      return 'Slide metadata';
  }
}

export function preferredScrollBehavior(prefersReducedMotion: boolean): ScrollBehavior {
  return prefersReducedMotion ? 'auto' : 'smooth';
}
