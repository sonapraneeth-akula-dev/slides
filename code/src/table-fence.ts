export type TableVariant = 'striped' | 'bordered' | 'compact' | 'minimal';
export type TableAlign = 'left' | 'center' | 'right';

export interface TableFenceOptions {
  readonly title?: string;
  readonly variant: TableVariant;
  readonly tone?: string;
  readonly align: readonly TableAlign[];
}

export interface ParsedTableCell {
  readonly text: string;
  readonly colspan: number;
  readonly rowspan: number;
  readonly skip: boolean;
}

export interface ParsedCsvTable {
  readonly options: TableFenceOptions;
  readonly header: readonly ParsedTableCell[];
  readonly rows: ReadonlyArray<readonly ParsedTableCell[]>;
}

const VALID_VARIANTS = new Set<string>(['striped', 'bordered', 'compact', 'minimal']);
const VALID_TONES = new Set<string>(['blue', 'teal', 'green', 'amber', 'red', 'purple']);
const VALID_ALIGNS = new Set<string>(['left', 'center', 'right']);

export function parseTableFenceInfo(info: string): TableFenceOptions {
  const title = /\btitle="([^"<>{}]{1,120})"/.exec(info)?.[1];
  const rawVariant = /\bvariant="([a-z]+)"/.exec(info)?.[1] ?? 'striped';
  if (!VALID_VARIANTS.has(rawVariant)) {
    throw new Error(`Unsupported table variant: ${rawVariant}`);
  }
  const rawTone = /\btone="([a-z]+)"/.exec(info)?.[1];
  if (rawTone !== undefined && !VALID_TONES.has(rawTone)) {
    throw new Error(`Unsupported table tone: ${rawTone}`);
  }
  const rawAlign = /\balign="([a-z,\s]+)"/.exec(info)?.[1];
  const align: TableAlign[] = [];
  if (rawAlign !== undefined) {
    for (const part of rawAlign.split(',').map(item => item.trim()).filter(Boolean)) {
      if (!VALID_ALIGNS.has(part)) {
        throw new Error(`Unsupported table column alignment: ${part}`);
      }
      align.push(part as TableAlign);
    }
  }
  return {
    ...(title ? { title } : {}),
    variant: rawVariant as TableVariant,
    ...(rawTone ? { tone: rawTone } : {}),
    align,
  };
}

export function parseCellSpanDirective(rawText: string): ParsedTableCell {
  const trimmed = rawText.trim();
  if (trimmed === '{~}') {
    return { text: '', colspan: 1, rowspan: 1, skip: true };
  }
  const match = /^\{((?:(?:colspan|rowspan)=\d+\s*)+)\}\s*([\s\S]*)$/.exec(trimmed);
  if (!match) {
    return { text: trimmed, colspan: 1, rowspan: 1, skip: false };
  }
  let colspan = 1;
  let rowspan = 1;
  for (const pair of match[1].trim().split(/\s+/)) {
    const [key, numStr] = pair.split('=');
    const value = Number(numStr);
    if (key === 'colspan') {
      if (!Number.isInteger(value) || value < 1 || value > 12) throw new Error('colspan must be 1–12');
      colspan = value;
    } else if (key === 'rowspan') {
      if (!Number.isInteger(value) || value < 1 || value > 20) throw new Error('rowspan must be 1–20');
      rowspan = value;
    }
  }
  return { text: match[2].trim(), colspan, rowspan, skip: false };
}

export function parseCsvRows(source: string, maxLength = 30_000): string[][] {
  if (source.length > maxLength) {
    throw new Error(`CSV block exceeds ${Math.round(maxLength / 1000)} KB limit.`);
  }
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  const normalized = source.replace(/\r\n/g, '\n').trim();
  if (!normalized) {
    throw new Error('Table block is empty.');
  }
  for (let idx = 0; idx < normalized.length; idx++) {
    const ch = normalized[idx];
    if (inQuotes) {
      if (ch === '"') {
        if (normalized[idx + 1] === '"') {
          cell += '"';
          idx++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"' && cell.trim() === '') {
      inQuotes = true;
      cell = '';
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      if (row.some(val => val.trim().length > 0)) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (inQuotes) {
    throw new Error('Unclosed quote in CSV table block.');
  }
  row.push(cell);
  if (row.some(val => val.trim().length > 0)) {
    rows.push(row);
  }
  if (rows.length < 1) {
    throw new Error('Table block needs at least a header row.');
  }
  if (rows.length > 200) {
    throw new Error('Table block exceeds 200 rows.');
  }
  for (const current of rows) {
    if (current.length > 20) {
      throw new Error('Table block exceeds 20 columns.');
    }
  }
  return rows;
}

export function parseTableFence(content: string, info = 'table'): ParsedCsvTable {
  const options = parseTableFenceInfo(info);
  const rawRows = parseCsvRows(content);
  const header = rawRows[0].map(parseCellSpanDirective);
  const rows = rawRows.slice(1).map(r => r.map(parseCellSpanDirective));
  return { options, header, rows };
}

function escapeCellHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function renderTableFenceHtml(parsed: ParsedCsvTable): string {
  const toneAttr = parsed.options.tone ? ` data-tone="${escapeCellHtml(parsed.options.tone)}"` : '';
  const captionHtml = parsed.options.title ? `<caption class="table-caption">${escapeCellHtml(parsed.options.title)}</caption>` : '';
  const renderCells = (cells: readonly ParsedTableCell[], tag: 'th' | 'td'): string => {
    let colCursor = 0;
    let pendingColspanSkip = 0;
    return cells.map(cell => {
      if (cell.skip) {
        if (pendingColspanSkip > 0) pendingColspanSkip--;
        else colCursor += 1;
        return '';
      }
      const colAlign = parsed.options.align[colCursor];
      colCursor += cell.colspan;
      pendingColspanSkip = cell.colspan - 1;
      const spanAttrs = `${cell.colspan > 1 ? ` colspan="${cell.colspan}"` : ''}${cell.rowspan > 1 ? ` rowspan="${cell.rowspan}"` : ''}`;
      const alignAttr = colAlign ? ` data-align="${colAlign}"` : '';
      return `<${tag}${spanAttrs}${alignAttr}>${escapeCellHtml(cell.text)}</${tag}>`;
    }).join('');
  };
  const thead = `<thead><tr>${renderCells(parsed.header, 'th')}</tr></thead>`;
  const tbody = parsed.rows.length
    ? `<tbody>${parsed.rows.map(r => `<tr>${renderCells(r, 'td')}</tr>`).join('')}</tbody>`
    : '';
  return `<div class="slide-table-wrap" data-variant="${parsed.options.variant}"${toneAttr}><table>${captionHtml}${thead}${tbody}</table></div>`;
}
