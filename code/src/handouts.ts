import { derived, getCatalog, live, type CatalogMap } from './runtime-data';
import type { AspectRatioSpec } from './slide-options';

type HandoutData = CatalogMap['handout-layouts'];
export type PdfLayout = keyof HandoutData;
const data = (): HandoutData => getCatalog('handout-layouts');
const layoutIds = derived(data, (layouts) => Object.keys(layouts) as PdfLayout[]);
export const pdfLayouts: readonly PdfLayout[] = live(layoutIds);

export interface PdfLayoutSpec {
  readonly id: PdfLayout;
  readonly label: string;
  readonly slidesPerPage: number;
  readonly columns: number;
  readonly rows: number;
  readonly ruledLines: boolean;
  readonly includeNotes: boolean;
  readonly pageWidthPx: number;
  readonly pageHeightPx: number;
  readonly filenameSuffix: string;
}

const optionList = derived(data, (layouts) =>
  (Object.keys(layouts) as PdfLayout[]).map((id) => ({ id, label: layouts[id].label })));
export const pdfLayoutOptions: ReadonlyArray<{ readonly id: PdfLayout; readonly label: string }> = live(optionList);

export function isValidPdfLayout(raw: unknown): raw is PdfLayout {
  return typeof raw === 'string' && pdfLayouts.includes(raw as PdfLayout);
}

export function resolvePdfLayout(raw: unknown, slideSpec: AspectRatioSpec): PdfLayoutSpec {
  const id: PdfLayout = isValidPdfLayout(raw) ? raw : 'slides';
  const { pageWidthPx, pageHeightPx, ...spec } = data()[id];
  return { id, ...spec, pageWidthPx: pageWidthPx ?? slideSpec.widthPx, pageHeightPx: pageHeightPx ?? slideSpec.heightPx };
}
export function chunkHandoutPages<T>(items: readonly T[], slidesPerPage: number): T[][] {
  const step = Math.max(1, Math.floor(slidesPerPage));
  const pages: T[][] = [];
  for (let i = 0; i < items.length; i += step) {
    pages.push(items.slice(i, i + step));
  }
  return pages;
}

export function buildHandoutCss(spec: PdfLayoutSpec, slideCssRatio: string): string {
  if (spec.id === 'slides') return '';
  return `
@page { size: ${spec.pageWidthPx}px ${spec.pageHeightPx}px; margin: 0; }
body.export-body[data-pdf-layout] { background: #fff; color: #0f172a; }
body.export-body[data-pdf-layout] .export-deck { display: block; padding: 0; max-width: none; margin: 0; gap: 0; }
.handout-sheet {
  box-sizing: border-box;
  width: ${spec.pageWidthPx}px;
  height: ${spec.pageHeightPx}px;
  padding: 34px 40px;
  background: #ffffff;
  color: #0f172a;
  display: flex;
  flex-direction: column;
  gap: 14px;
  overflow: hidden;
  page-break-after: always;
  break-after: page;
}
.handout-sheet:last-child { page-break-after: auto; break-after: auto; }
.handout-header {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  padding-bottom: 6px;
  border-bottom: 1px solid #cbd5e1;
  font-size: 12px;
  color: #475569;
}
.handout-header strong { color: #0f172a; font-size: 13px; }
.handout-grid {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: repeat(${spec.columns}, minmax(0, 1fr));
  grid-template-rows: repeat(${spec.rows}, minmax(0, 1fr));
  gap: 18px;
  align-items: center;
}
.handout-grid[data-pdf-layout="notes"] { display: flex; flex-direction: column; align-items: stretch; }
.handout-cell { min-width: 0; min-height: 0; width: 100%; height: 100%; display: flex; flex-direction: column; justify-content: center; gap: 6px; }
.handout-grid[data-pdf-layout="handout-3"] .handout-cell {
  display: grid;
  grid-template-columns: 1.18fr 1fr;
  gap: 18px;
  align-items: center;
}
.handout-grid[data-pdf-layout="notes"] .handout-cell {
  flex: 1;
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
  gap: 18px;
  justify-content: stretch;
}
.handout-cell .export-frame {
  width: 100%;
  height: auto;
  max-height: 100%;
  aspect-ratio: ${slideCssRatio};
  border: 1px solid #cbd5e1;
  box-shadow: none;
  container-type: inline-size;
}
.handout-cell .export-frame .stage { font-size: 2.2cqw; }
.handout-slide-caption { margin: 0; font-size: 11px; color: #64748b; font-variant-numeric: tabular-nums; }
.handout-ruled { display: flex; flex-direction: column; justify-content: space-evenly; height: 86%; gap: 10px; }
.handout-line { border-bottom: 1px solid #cbd5e1; height: 1px; width: 100%; }
.handout-notes-body {
  border-top: 2px solid #cbd5e1;
  padding-top: 12px;
  font-size: 13px;
  line-height: 1.52;
  color: #1e293b;
  overflow: hidden;
}
.handout-notes-heading { display: block; margin-bottom: 6px; font-size: 12px; text-transform: uppercase; letter-spacing: 0.05em; color: #475569; }
.handout-notes-empty { margin: 0; color: #94a3b8; font-style: italic; }
`;
}
