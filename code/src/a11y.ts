import type { ChartData } from './fence-validation';
import { getCatalog } from './runtime-data';

export interface ChartThemeColors {
  readonly text: string;
  readonly muted: string;
  readonly axisLine: string;
  readonly splitLine: string;
}

export function resolveChartThemeColors(isDark: boolean): ChartThemeColors {
  const { light, dark } = getCatalog('slide-options').chartPalettes;
  return isDark ? dark : light;
}

export function chartPointCount(chart: ChartData): number {
  if (chart.type === 'scatter' || chart.type === 'heatmap') {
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
  if (chart.type === 'heatmap') {
    const pt = chart.series[0]?.data[index];
    if (Array.isArray(pt) && pt.length === 3) {
      const xLabel = chart.labels[pt[0]] ?? String(pt[0]);
      const yLabel = chart.yLabels?.[pt[1]] ?? String(pt[1]);
      return `${index + 1} of ${total}, ${xLabel} × ${yLabel} — ${pt[2]}${suffix}`;
    }
  }
  const label = chart.labels[index] ?? `Point ${index + 1}`;
  const readings = chart.series.map(series => {
    const raw = series.data[index];
    if (raw === null || raw === undefined) {
      return `${series.name}: no value`;
    }
    if (Array.isArray(raw)) {
      if (raw.length === 5) {
        return `${series.name}: min ${raw[0]}, Q1 ${raw[1]}, median ${raw[2]}, Q3 ${raw[3]}, max ${raw[4]}`;
      }
      return `${series.name}: (${raw.join(', ')})`;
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
