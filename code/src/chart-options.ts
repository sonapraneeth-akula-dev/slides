import type { ChartThemeColors } from './a11y';
import type { ChartData } from './fence-validation';

export interface WaterfallComputed {
  readonly base: Array<number | '-'>;
  readonly positive: Array<number | '-'>;
  readonly negative: Array<number | '-'>;
  readonly total: Array<number | '-'>;
}

export function computeWaterfallSeries(deltas: readonly number[], totals?: readonly boolean[]): WaterfallComputed {
  const base: Array<number | '-'> = [];
  const positive: Array<number | '-'> = [];
  const negative: Array<number | '-'> = [];
  const total: Array<number | '-'> = [];
  let running = 0;
  for (let i = 0; i < deltas.length; i++) {
    const val = deltas[i];
    const isTotal = totals?.[i] === true;
    if (isTotal) {
      const shown = val !== 0 ? val : running;
      running = shown;
      base.push(0);
      positive.push('-');
      negative.push('-');
      total.push(shown);
      continue;
    }
    if (val >= 0) {
      base.push(Math.round(running * 1000) / 1000);
      positive.push(val);
      negative.push('-');
      total.push('-');
      running += val;
    } else {
      const next = running + val;
      base.push(Math.round(next * 1000) / 1000);
      positive.push('-');
      negative.push(Math.abs(val));
      total.push('-');
      running = next;
    }
  }
  return { base, positive, negative, total };
}

export interface TreemapNode {
  readonly name: string;
  readonly value?: number;
  readonly children?: TreemapNode[];
}

export function buildTreemapData(labels: readonly string[], values: readonly number[], parents?: ReadonlyArray<string | null>): TreemapNode[] {
  if (!parents?.some(Boolean)) {
    return labels.map((name, idx) => ({ name, value: values[idx] ?? 0 }));
  }
  const groups = new Map<string, TreemapNode[]>();
  const roots: TreemapNode[] = [];
  for (let i = 0; i < labels.length; i++) {
    const parent = parents[i]?.trim();
    const leaf: TreemapNode = { name: labels[i], value: values[i] ?? 0 };
    if (!parent) {
      roots.push(leaf);
    } else {
      const list = groups.get(parent) ?? [];
      list.push(leaf);
      groups.set(parent, list);
    }
  }
  for (const [groupName, children] of groups) {
    roots.push({ name: groupName, children });
  }
  return roots;
}

export function buildChartAccessibleRows(chart: ChartData): { readonly headers: string[]; readonly rows: string[][] } {
  if (chart.type === 'heatmap') {
    const headers = [chart.x || 'X', chart.y || 'Y', chart.series[0]?.name || 'Value'];
    const rows = chart.series[0].data.map(item => {
      const [xIdx, yIdx, val] = item as [number, number, number];
      return [chart.labels[xIdx] ?? String(xIdx), chart.yLabels?.[yIdx] ?? String(yIdx), String(val)];
    });
    return { headers, rows };
  }
  const headers = [chart.x || 'Category', ...chart.series.map(item => item.name)];
  const rowCount = chart.type === 'scatter'
    ? Math.max(...chart.series.map(item => item.data.length))
    : chart.labels.length;
  const rows: string[][] = [];
  for (let i = 0; i < rowCount; i++) {
    rows.push([
      chart.labels[i] || String(i + 1),
      ...chart.series.map(item => {
        const val = item.data[i];
        return Array.isArray(val) ? val.join(', ') : String(val ?? '');
      }),
    ]);
  }
  return { headers, rows };
}

export function buildEChartsOption(
  chart: ChartData,
  chartColors: ChartThemeColors,
  canvasWidth: number,
  animate: boolean,
): Record<string, unknown> {
  const suffix = chart.valueSuffix ?? '';
  const baseFs = Math.max(7.4, Math.min(10.2, canvasWidth * 0.02));

  if (chart.type === 'radar') {
    const flatValues = chart.series.flatMap(s => s.data as number[]);
    const defaultMax = Math.max(1, ...flatValues) * 1.15;
    const indicators = chart.labels.map((name, idx) => ({
      name,
      max: Array.isArray(chart.radarMax) ? chart.radarMax[idx] : (chart.radarMax ?? Math.ceil(defaultMax)),
    }));
    return {
      animation: animate,
      tooltip: { trigger: 'item', renderMode: 'richText' },
      legend: { show: chart.series.length > 1, top: 0, textStyle: { fontSize: baseFs, fontWeight: 600, color: chartColors.text } },
      radar: {
        indicator: indicators,
        radius: '62%',
        center: ['50%', '55%'],
        axisName: { color: chartColors.text, fontSize: baseFs, fontWeight: 600 },
        splitLine: { lineStyle: { color: chartColors.splitLine } },
        axisLine: { lineStyle: { color: chartColors.axisLine } },
      },
      series: [{
        type: 'radar',
        data: chart.series.map(s => ({
          name: s.name,
          value: s.data as number[],
          ...(s.color ? { itemStyle: { color: s.color }, lineStyle: { color: s.color } } : {}),
          ...(s.area ? { areaStyle: { opacity: 0.2 } } : {}),
        })),
      }],
    };
  }

  if (chart.type === 'funnel') {
    const s = chart.series[0];
    return {
      animation: animate,
      tooltip: { trigger: 'item', renderMode: 'richText' },
      legend: { show: true, top: 0, textStyle: { fontSize: baseFs, fontWeight: 600, color: chartColors.text } },
      series: [{
        name: s.name,
        type: 'funnel',
        left: '12%',
        width: '76%',
        top: '18%',
        bottom: '8%',
        sort: 'descending',
        gap: 3,
        label: { show: true, position: 'inside', fontSize: baseFs, fontWeight: 700, formatter: `{b}: {c}${suffix}` },
        data: chart.labels.map((name, idx) => ({
          name,
          value: s.data[idx] as number,
          ...(s.pointColors?.[idx] ? { itemStyle: { color: s.pointColors[idx]! } } : {}),
        })),
      }],
    };
  }

  if (chart.type === 'treemap') {
    const s = chart.series[0];
    return {
      animation: animate,
      tooltip: { trigger: 'item', renderMode: 'richText' },
      series: [{
        name: s.name,
        type: 'treemap',
        roam: false,
        breadcrumb: { show: false },
        top: '4%',
        bottom: '4%',
        left: '2%',
        right: '2%',
        label: { show: true, fontSize: baseFs, fontWeight: 700, formatter: `{b}\n{c}${suffix}` },
        itemStyle: { borderColor: chartColors.splitLine, borderWidth: 2, gapWidth: 2 },
        data: buildTreemapData(chart.labels, s.data as number[], chart.parents),
      }],
    };
  }

  if (chart.type === 'heatmap') {
    const pts = chart.series[0].data as Array<[number, number, number]>;
    const vals = pts.map(p => p[2]);
    const minVal = Math.min(...vals);
    const maxVal = Math.max(...vals);
    return {
      animation: animate,
      tooltip: { position: 'top', renderMode: 'richText' },
      grid: { left: '8%', right: '10%', top: '8%', bottom: '18%', containLabel: true },
      xAxis: {
        type: 'category',
        data: chart.labels,
        splitArea: { show: true },
        axisLabel: { fontSize: baseFs * 0.95, fontWeight: 600, color: chartColors.text },
      },
      yAxis: {
        type: 'category',
        data: chart.yLabels ?? [],
        splitArea: { show: true },
        axisLabel: { fontSize: baseFs * 0.95, fontWeight: 600, color: chartColors.text },
      },
      visualMap: {
        min: minVal,
        max: maxVal === minVal ? minVal + 1 : maxVal,
        calculable: false,
        orient: 'vertical',
        right: '1%',
        top: 'center',
        textStyle: { fontSize: baseFs * 0.85, color: chartColors.muted },
      },
      series: [{
        name: chart.series[0].name,
        type: 'heatmap',
        data: pts,
        label: { show: chart.showValues !== false, fontSize: baseFs * 0.92, fontWeight: 700 },
      }],
    };
  }

  if (chart.type === 'waterfall') {
    const wf = computeWaterfallSeries(chart.series[0].data as number[], chart.totals);
    const hasTotals = wf.total.some(v => v !== '-');
    return {
      animation: animate,
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, renderMode: 'richText' },
      legend: { show: true, top: 0, textStyle: { fontSize: baseFs, fontWeight: 600, color: chartColors.text } },
      grid: { left: '6%', right: '4%', bottom: '12%', top: '18%', containLabel: true },
      xAxis: {
        type: 'category',
        data: chart.labels,
        axisLine: { lineStyle: { color: chartColors.axisLine } },
        axisTick: { show: false },
        axisLabel: { fontSize: baseFs * 0.96, fontWeight: 600, color: chartColors.text },
      },
      yAxis: {
        type: 'value',
        name: chart.y,
        max: chart.yMax,
        splitLine: { lineStyle: { color: chartColors.splitLine } },
        axisLabel: { fontSize: baseFs * 0.96, color: chartColors.muted, formatter: suffix && !chart.y ? `{value}${suffix}` : undefined },
      },
      series: [
        {
          name: 'Base',
          type: 'bar',
          stack: 'waterfall',
          silent: true,
          itemStyle: { borderColor: 'transparent', color: 'transparent' },
          emphasis: { itemStyle: { borderColor: 'transparent', color: 'transparent' } },
          tooltip: { show: false },
          data: wf.base,
        },
        {
          name: 'Increase',
          type: 'bar',
          stack: 'waterfall',
          itemStyle: { color: '#059669' },
          label: chart.showValues ? { show: true, position: 'top', fontSize: baseFs * 0.92, fontWeight: 700, color: chartColors.text } : undefined,
          data: wf.positive,
        },
        {
          name: 'Decrease',
          type: 'bar',
          stack: 'waterfall',
          itemStyle: { color: '#dc2626' },
          label: chart.showValues ? { show: true, position: 'bottom', fontSize: baseFs * 0.92, fontWeight: 700, color: chartColors.text } : undefined,
          data: wf.negative,
        },
        ...(hasTotals ? [{
          name: 'Total',
          type: 'bar',
          stack: 'waterfall',
          itemStyle: { color: '#2563eb' },
          label: chart.showValues ? { show: true, position: 'top', fontSize: baseFs * 0.92, fontWeight: 700, color: chartColors.text } : undefined,
          data: wf.total,
        }] : []),
      ],
    };
  }

  const round = chart.type === 'pie' || chart.type === 'donut';
  const markLineData = !round && chart.lines?.length
    ? chart.lines.map(ln => {
        const hPos = ln.labelPos === 'start' ? 'insideStartTop'
          : ln.labelPos === 'middle' ? 'insideMiddleTop'
          : 'insideEndTop';
        return {
          ...(ln.y !== undefined ? { yAxis: ln.y } : { xAxis: ln.x }),
          name: ln.label ?? '',
          lineStyle: { color: ln.color || chartColors.axisLine, type: ln.style || 'dashed', width: 1.5 },
          label: ln.label ? { show: true, formatter: ln.label, fontSize: baseFs, fontWeight: 700, color: ln.color || chartColors.muted, position: ln.y !== undefined ? hPos : 'end' } : { show: false },
        };
      })
    : undefined;
  const markAreaData = !round && chart.zones?.length
    ? chart.zones.map(zn => [
        {
          ...(zn.xMin !== undefined ? { xAxis: zn.xMin } : {}),
          ...(zn.yMin !== undefined ? { yAxis: zn.yMin } : {}),
          name: zn.label ?? '',
          itemStyle: { color: zn.color || chartColors.axisLine, opacity: 0.1 },
          label: zn.label ? { show: true, position: 'inside', fontSize: baseFs, fontWeight: 600, color: chartColors.muted } : { show: false },
        },
        {
          ...(zn.xMax !== undefined ? { xAxis: zn.xMax } : {}),
          ...(zn.yMax !== undefined ? { yAxis: zn.yMax } : {}),
        },
      ])
    : undefined;

  const hasSecondaryY = chart.type === 'combo' && (Boolean(chart.y2) || chart.series.some(s => s.yAxisIndex === 1));
  const primaryYAxis = {
    type: 'value',
    name: chart.y,
    nameLocation: chart.y ? 'middle' : undefined,
    nameGap: chart.y ? Math.round(baseFs * 3.2) : undefined,
    nameTextStyle: { fontSize: baseFs, fontWeight: 700, color: chartColors.text },
    max: chart.yMax,
    splitNumber: 4,
    axisLine: { show: true, lineStyle: { color: chartColors.axisLine } },
    axisTick: { show: true, lineStyle: { color: chartColors.axisLine } },
    splitLine: { show: true, lineStyle: { color: chartColors.splitLine } },
    axisLabel: { fontSize: baseFs * 0.96, color: chartColors.muted, formatter: suffix && !chart.y ? `{value}${suffix}` : undefined },
  };
  const secondaryYAxis = {
    type: 'value',
    name: chart.y2,
    nameLocation: chart.y2 ? 'middle' : undefined,
    nameGap: chart.y2 ? Math.round(baseFs * 3.2) : undefined,
    nameTextStyle: { fontSize: baseFs, fontWeight: 700, color: chartColors.text },
    max: chart.y2Max,
    splitNumber: 4,
    axisLine: { show: true, lineStyle: { color: chartColors.axisLine } },
    axisTick: { show: true, lineStyle: { color: chartColors.axisLine } },
    splitLine: { show: false },
    axisLabel: { fontSize: baseFs * 0.96, color: chartColors.muted },
  };

  const showLegend = round || chart.series.length > 1;
  return {
    animation: animate,
    tooltip: { trigger: round ? 'item' : 'axis', renderMode: 'richText' },
    legend: { show: showLegend, top: 0, itemWidth: 12, itemHeight: 7, itemGap: 8, textStyle: { fontSize: baseFs, fontWeight: 600, color: chartColors.text } },
    grid: { left: chart.y ? '8%' : '5%', right: hasSecondaryY ? '8%' : '4%', bottom: chart.x ? '14%' : '8%', top: showLegend ? '20%' : '10%', containLabel: true },
    xAxis: round ? undefined : {
      type: chart.type === 'scatter' ? 'value' : 'category',
      data: chart.type === 'scatter' ? undefined : chart.labels,
      name: chart.x,
      nameLocation: chart.x ? 'middle' : undefined,
      nameGap: chart.x ? Math.round(baseFs * 2.1) : undefined,
      nameTextStyle: { fontSize: baseFs, fontWeight: 700, color: chartColors.text },
      axisLine: { lineStyle: { color: chartColors.axisLine } },
      axisTick: { show: false },
      axisLabel: { fontSize: baseFs * 0.96, fontWeight: 600, color: chartColors.text, interval: chart.labels.length <= 10 ? 0 : 'auto', lineHeight: Math.round(baseFs * 1.2) },
    },
    yAxis: round ? undefined : (hasSecondaryY ? [primaryYAxis, secondaryYAxis] : primaryYAxis),
    series: chart.series.map((item, sIdx) => {
      const seriesChartKind = round ? 'pie'
        : chart.type === 'boxplot' ? 'boxplot'
        : chart.type === 'scatter' ? 'scatter'
        : chart.type === 'combo' ? (item.chartType === 'area' ? 'line' : (item.chartType ?? (sIdx === 0 ? 'bar' : 'line')))
        : (chart.type === 'bar' || chart.type === 'stacked-bar' || chart.type === 'histogram') ? 'bar'
        : 'line';
      const isBarLike = seriesChartKind === 'bar';
      const stackGroup = chart.type === 'stacked-bar' || chart.stack === true
        ? 'total'
        : typeof item.stack === 'string'
          ? item.stack
          : item.stack === true
            ? 'total'
            : undefined;
      const yAxisIndex = hasSecondaryY
        ? (item.yAxisIndex ?? (sIdx > 0 && item.chartType !== 'bar' && chart.y2 ? 1 : 0))
        : undefined;
      return {
        name: item.name,
        type: seriesChartKind,
        ...(stackGroup ? { stack: stackGroup } : {}),
        ...(yAxisIndex !== undefined ? { yAxisIndex } : {}),
        barMaxWidth: chart.type === 'histogram' ? undefined : isBarLike ? (chart.series.length === 1 || stackGroup ? 58 : 34) : undefined,
        ...(chart.type === 'histogram' ? { barCategoryGap: '0%', barWidth: '98%' } : {}),
        connectNulls: item.connectNulls === true,
        symbol: !round && !isBarLike && seriesChartKind !== 'boxplot' ? 'circle' : undefined,
        symbolSize: item.symbolSize ?? (!round && !isBarLike && seriesChartKind !== 'boxplot' ? 5 : undefined),
        itemStyle: item.color ? { color: item.color } : undefined,
        lineStyle: seriesChartKind === 'line'
          ? { type: item.style || 'solid', width: 2.3, ...(item.color ? { color: item.color } : {}) }
          : undefined,
        areaStyle: chart.type === 'area' || item.area || item.chartType === 'area' ? { opacity: 0.16 } : undefined,
        label: chart.showValues && isBarLike
          ? { show: true, position: stackGroup ? 'inside' : 'top', fontSize: baseFs * 0.94, fontWeight: 700, color: chartColors.text, formatter: `{c}${suffix}` }
          : undefined,
        center: round ? ['50%', '55%'] : undefined,
        radius: chart.type === 'donut' ? ['36%', '60%'] : chart.type === 'pie' ? '60%' : undefined,
        data: round
          ? item.data.map((value, index) => ({ value: value as number, name: chart.labels[index] }))
          : (item.pointColors || item.ghostPoints)
            ? item.data.map((value, index) => {
                if (item.ghostPoints?.[index]) {
                  return { value, itemStyle: { color: 'rgba(148, 163, 184, 0.34)', borderColor: '#64748b', borderWidth: 1.5, borderType: 'dashed' as const } };
                }
                if (item.pointColors?.[index]) {
                  return { value, itemStyle: { color: item.pointColors[index]! } };
                }
                return value;
              })
            : item.data,
        ...(sIdx === 0 && markLineData ? { markLine: { silent: true, symbol: 'none', data: markLineData } } : {}),
        ...(sIdx === 0 && markAreaData ? { markArea: { silent: true, data: markAreaData } } : {}),
      };
    }),
  };
}
