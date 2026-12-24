import { parseChart, type ChartData, type ChartPointValue, type ChartSeries, type ChartType, type LinkedChartSpec } from './fence-validation';
import { parseCsvRows } from './table-fence';

const MAX_DATA_FILE_CHARS = 1_000_000;

function parseNumericCell(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const num = Number(trimmed);
  if (!Number.isFinite(num)) throw new Error(`Non-numeric chart value "${trimmed}".`);
  return num;
}

function extractFromCsv(fileText: string, rawSpec: Record<string, unknown>): { labels: string[]; yLabels?: string[]; series: ChartSeries[] } {
  const rows = parseCsvRows(fileText, MAX_DATA_FILE_CHARS);
  if (rows.length < 2) throw new Error('Chart CSV must contain a header row and at least one data row.');
  const headers = rows[0].map(h => h.trim());
  const dataRows = rows.slice(1);
  const type = String(rawSpec.type) as ChartType;

  if (type === 'scatter') {
    const seriesCols = Array.isArray(rawSpec.seriesColumns) ? (rawSpec.seriesColumns as string[]) : undefined;
    const xIdx = seriesCols?.[0] ? headers.indexOf(seriesCols[0]) : 0;
    const yIdx = seriesCols?.[1] ? headers.indexOf(seriesCols[1]) : 1;
    if (xIdx < 0 || yIdx < 0 || headers.length < 2) throw new Error('Scatter CSV requires X and Y numeric columns.');
    const points: ChartPointValue[] = dataRows.map(r => {
      const x = parseNumericCell(r[xIdx] ?? '');
      const y = parseNumericCell(r[yIdx] ?? '');
      if (x === null || y === null) throw new Error('Scatter CSV rows require numeric X and Y values.');
      return [x, y];
    });
    return {
      labels: [],
      series: [{ name: `${headers[xIdx]} vs ${headers[yIdx]}`, data: points }],
    };
  }

  const labelColName = typeof rawSpec.labelColumn === 'string' ? rawSpec.labelColumn : undefined;
  const labelIdx = labelColName ? headers.indexOf(labelColName) : 0;
  if (labelIdx < 0) throw new Error(`CSV column "${labelColName}" not found.`);

  if (type === 'boxplot') {
    const valCols = headers.map((_, idx) => idx).filter(idx => idx !== labelIdx);
    if (valCols.length < 5) throw new Error('Boxplot CSV requires label + 5 summary columns (min, q1, median, q3, max).');
    const labels = dataRows.map(r => (r[labelIdx] ?? '').trim());
    const tuples: ChartPointValue[] = dataRows.map(r => {
      const five = valCols.slice(0, 5).map(idx => {
        const num = parseNumericCell(r[idx] ?? '');
        if (num === null) throw new Error('Boxplot CSV summary values cannot be empty.');
        return num;
      });
      return [five[0], five[1], five[2], five[3], five[4]];
    });
    return { labels, series: [{ name: headers[valCols[2]] || 'Summary', data: tuples }] };
  }

  const requestedSeries = Array.isArray(rawSpec.seriesColumns) ? (rawSpec.seriesColumns as string[]) : undefined;
  const seriesIndices = requestedSeries
    ? requestedSeries.map(col => {
        const idx = headers.indexOf(col);
        if (idx < 0) throw new Error(`CSV column "${col}" not found.`);
        return idx;
      })
    : headers.map((_, idx) => idx).filter(idx => idx !== labelIdx);

  if (!seriesIndices.length) throw new Error('Chart CSV must contain at least one numeric series column.');
  const labels = dataRows.map(r => (r[labelIdx] ?? '').trim());
  const series: ChartSeries[] = seriesIndices.map(colIdx => ({
    name: headers[colIdx] || `Series ${colIdx}`,
    data: dataRows.map(r => parseNumericCell(r[colIdx] ?? '')),
  }));
  return { labels, series };
}

function extractFromJson(
  fileText: string,
  rawSpec: Record<string, unknown>,
): { labels: string[]; yLabels?: string[]; series: ChartSeries[] } {
  const parsed: unknown = JSON.parse(fileText);
  if (Array.isArray(parsed)) {
    if (!parsed.length || !parsed.every(row => row && typeof row === 'object' && !Array.isArray(row))) {
      throw new Error('Chart JSON array must contain non-empty row objects.');
    }
    const rows = parsed as Array<Record<string, unknown>>;
    const keys = Object.keys(rows[0]);
    const labelKey = typeof rawSpec.labelColumn === 'string'
      ? rawSpec.labelColumn
      : (keys.find(k => typeof rows[0][k] === 'string') ?? keys[0]);
    if (!labelKey || !keys.includes(labelKey)) throw new Error('Chart JSON row objects require a label field.');
    const requestedCols = Array.isArray(rawSpec.seriesColumns)
      ? (rawSpec.seriesColumns as string[])
      : keys.filter(k => k !== labelKey && rows.some(r => typeof r[k] === 'number'));
    if (!requestedCols.length) throw new Error('Chart JSON row objects require at least one numeric series field.');
    return {
      labels: rows.map(r => String(r[labelKey] ?? '')),
      series: requestedCols.map(col => ({
        name: col,
        data: rows.map(r => (r[col] === null || r[col] === undefined ? null : Number(r[col]))),
      })),
    };
  }
  if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    if (!Array.isArray(obj.labels) || !Array.isArray(obj.series)) {
      throw new Error('Chart JSON object must provide "labels" and "series" arrays.');
    }
    return {
      labels: obj.labels as string[],
      ...(Array.isArray(obj.yLabels) ? { yLabels: obj.yLabels as string[] } : {}),
      series: obj.series as ChartSeries[],
    };
  }
  throw new Error('Unsupported chart JSON structure.');
}

export function resolveLinkedChartData(linked: LinkedChartSpec, fileText: string): ChartData {
  if (fileText.length > MAX_DATA_FILE_CHARS) {
    throw new Error('Linked chart data file exceeds 1 MB limit.');
  }
  const cleanText = fileText.replace(/^\uFEFF/, '');
  const extracted = linked.srcRel.toLowerCase().endsWith('.csv')
    ? extractFromCsv(cleanText, linked.rawSpec)
    : extractFromJson(cleanText, linked.rawSpec);

  const merged: Record<string, unknown> = { ...linked.rawSpec };
  delete merged.src;
  delete merged.labelColumn;
  delete merged.seriesColumns;
  if (merged.labels === undefined) merged.labels = extracted.labels;
  if (merged.yLabels === undefined && extracted.yLabels) merged.yLabels = extracted.yLabels;
  if (merged.series === undefined) merged.series = extracted.series;
  return parseChart(JSON.stringify(merged));
}
