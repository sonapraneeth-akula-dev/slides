import { describe, expect, test } from 'bun:test';
import {
  chartPointCount,
  formatChartPointAnnouncement,
  metadataAriaLabel,
  preferredScrollBehavior,
  resolveChartThemeColors,
} from '../src/a11y';
import type { ChartData } from '../src/fence-validation';
import { isDarkTheme, themeNames, themePresets } from '../src/slide-options';

function relativeLuminance(hex: string): number {
  const raw = hex.replace('#', '');
  const channels = [0, 2, 4].map(offset => {
    const srgb = Number.parseInt(raw.slice(offset, offset + 2), 16) / 255;
    return srgb <= 0.03928 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrastRatio(hexA: string, hexB: string): number {
  const lumA = relativeLuminance(hexA);
  const lumB = relativeLuminance(hexB);
  return (Math.max(lumA, lumB) + 0.05) / (Math.min(lumA, lumB) + 0.05);
}

describe('WCAG 2.2 AA accessibility helpers and contrast guarantees', () => {
  for (const name of themeNames) {
    test(`chart axis/legend palette meets >= 4.5:1 AA contrast on "${name}" theme`, () => {
      const palette = themePresets[name];
      const chartColors = resolveChartThemeColors(isDarkTheme(name));
      expect(contrastRatio(palette.surface, chartColors.text)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(palette.surface, chartColors.muted)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(palette.surface, palette.accent)).toBeGreaterThanOrEqual(3.0);
    });
  }

  test('formats screen-reader announcements for multi-series bar and scatter charts', () => {
    const barChart: ChartData = {
      type: 'bar',
      labels: ['Before', 'After'],
      valueSuffix: 'ms',
      series: [
        { name: 'p50', data: [14, 6] },
        { name: 'p99', data: [48, null] },
      ],
    };
    expect(chartPointCount(barChart)).toBe(2);
    expect(formatChartPointAnnouncement(barChart, 0)).toBe('1 of 2, Before — p50: 14ms; p99: 48ms');
    expect(formatChartPointAnnouncement(barChart, 1)).toBe('2 of 2, After — p50: 6ms; p99: no value');

    const scatterChart: ChartData = {
      type: 'scatter',
      labels: [],
      series: [{ name: 'Samples', data: [[10, 25], [20, 50]] }],
    };
    expect(chartPointCount(scatterChart)).toBe(2);
    expect(formatChartPointAnnouncement(scatterChart, 1)).toBe('2 of 2, Point 2 — Samples: (20, 50)');
  });

  test('maps slide metadata kinds to accessible labels and honors reduced motion', () => {
    expect(metadataAriaLabel('slideNumber')).toBe('Slide position');
    expect(metadataAriaLabel('footer')).toBe('Slide footer');
    expect(metadataAriaLabel('logo')).toBe('Brand mark');
    expect(preferredScrollBehavior(true)).toBe('auto');
    expect(preferredScrollBehavior(false)).toBe('smooth');
  });
});
