import { chunkHandoutPages, resolvePdfLayout, type PdfLayout } from './handouts';
import { resolveAutoAdvanceDuration } from './kiosk';
import { markdown, renderInk, renderStage, type Slide, type Stage, type Stroke } from './render';
import { resolveAspectRatio, resolveTransition } from './slide-options';
import { applyCatalogs, type CatalogName } from './runtime-data';

export interface ExportFrame {
  slide: Slide;
  step: number;
  strokes: Stroke[];
  notes?: string;
}

export interface ExportDocumentData {
  stage: Stage;
  frames: ExportFrame[];
  pdfLayout?: PdfLayout;
  /** Catalog snapshot taken at export time so the standalone file never needs /data. */
  catalogs?: Partial<Record<CatalogName, unknown>>;
}

const svgNs = 'http://www.w3.org/2000/svg';

function buildStageFrame(ratioCss: string, viewBoxHeight: number): { stageFrame: HTMLDivElement; stage: HTMLDivElement; ink: SVGSVGElement } {
  const stageFrame = document.createElement('div');
  stageFrame.className = 'stage-frame export-frame';
  stageFrame.style.setProperty('--slide-aspect', ratioCss);
  const stage = document.createElement('div');
  stage.className = 'stage';
  const ink = document.createElementNS(svgNs, 'svg');
  ink.setAttribute('class', 'ink');
  ink.setAttribute('viewBox', `0 0 1000 ${viewBoxHeight}`);
  ink.setAttribute('preserveAspectRatio', 'none');
  ink.setAttribute('aria-hidden', 'true');
  stageFrame.append(stage, ink);
  return { stageFrame, stage, ink };
}

async function renderAll(): Promise<void> {
  const payloadEl = document.getElementById('slides-export-payload');
  const deckHost = document.getElementById('export-deck');
  if (!payloadEl?.textContent || !deckHost) {
    document.documentElement.dataset.exportError = 'Missing export payload';
    return;
  }
  const data = JSON.parse(payloadEl.textContent) as ExportDocumentData;
  if (data.catalogs) applyCatalogs(data.catalogs);
  const ratioSpec = resolveAspectRatio(data.stage.master?.aspectRatio);
  deckHost.replaceChildren();
  if (data.pdfLayout && data.pdfLayout !== 'slides') {
    document.body.dataset.pdfLayout = data.pdfLayout;
    const layoutSpec = resolvePdfLayout(data.pdfLayout, ratioSpec);
    const pages = chunkHandoutPages(data.frames, layoutSpec.slidesPerPage);
    for (let pIdx = 0; pIdx < pages.length; pIdx++) {
      const sheet = document.createElement('section');
      sheet.className = 'handout-sheet';
      sheet.dataset.sheetIndex = String(pIdx);
      const header = document.createElement('header');
      header.className = 'handout-header';
      const titleEl = document.createElement('strong');
      titleEl.textContent = data.stage.title;
      const pageNumEl = document.createElement('span');
      pageNumEl.textContent = `Page ${pIdx + 1} / ${pages.length}`;
      header.append(titleEl, pageNumEl);
      const grid = document.createElement('div');
      grid.className = 'handout-grid';
      grid.dataset.pdfLayout = layoutSpec.id;
      for (const frame of pages[pIdx]) {
        const cell = document.createElement('div');
        cell.className = 'handout-cell';
        cell.dataset.slideId = frame.slide.id;
        const { stageFrame, stage, ink } = buildStageFrame(ratioSpec.cssRatio, ratioSpec.viewBoxHeight);
        if (layoutSpec.ruledLines) {
          const leftWrap = document.createElement('div');
          leftWrap.append(stageFrame);
          const ruled = document.createElement('div');
          ruled.className = 'handout-ruled';
          ruled.setAttribute('aria-label', 'Note lines');
          for (let lineIdx = 0; lineIdx < 7; lineIdx++) {
            const line = document.createElement('div');
            line.className = 'handout-line';
            ruled.append(line);
          }
          cell.append(leftWrap, ruled);
        } else if (layoutSpec.includeNotes) {
          const notesWrap = document.createElement('div');
          notesWrap.className = 'handout-notes-body';
          const heading = document.createElement('strong');
          heading.className = 'handout-notes-heading';
          heading.textContent = `Speaker notes — Slide ${frame.slide.index + 1}`;
          notesWrap.append(heading);
          if (frame.notes?.trim()) {
            notesWrap.append(markdown(frame.notes));
          } else {
            const empty = document.createElement('p');
            empty.className = 'handout-notes-empty';
            empty.textContent = 'No speaker notes for this slide.';
            notesWrap.append(empty);
          }
          cell.append(stageFrame, notesWrap);
        } else {
          cell.append(stageFrame);
        }
        grid.append(cell);
        await renderStage(stage, data.stage, frame.slide, frame.step);
        renderInk(ink, frame.strokes, frame.slide.id, frame.step, data.stage.master?.aspectRatio);
      }
      sheet.append(header, grid);
      deckHost.append(sheet);
    }
  } else {
    if (data.stage.master?.loop === true) deckHost.dataset.loop = 'true';
    for (let i = 0; i < data.frames.length; i++) {
      const frame = data.frames[i];
      const section = document.createElement('section');
      section.className = 'export-slide';
      section.dataset.slideIndex = String(i);
      section.dataset.slideId = frame.slide.id;
      section.dataset.transition = resolveTransition(frame.slide.transition, data.stage.master?.transition);
      const dur = resolveAutoAdvanceDuration(frame.slide.duration, data.stage.master?.duration);
      if (dur !== null) section.dataset.duration = String(dur);
      section.setAttribute('aria-label', `Slide ${i + 1} of ${data.frames.length}`);
      const { stageFrame, stage, ink } = buildStageFrame(ratioSpec.cssRatio, ratioSpec.viewBoxHeight);
      section.append(stageFrame);
      deckHost.append(section);
      await renderStage(stage, data.stage, frame.slide, frame.step);
      renderInk(ink, frame.strokes, frame.slide.id, frame.step, data.stage.master?.aspectRatio);
    }
  }
  await Promise.all(
    [...deckHost.querySelectorAll<HTMLImageElement>('img')].map(img =>
      img.complete ? Promise.resolve() : new Promise<void>(resolve => {
        img.addEventListener('load', () => resolve(), { once: true });
        img.addEventListener('error', () => resolve(), { once: true });
      }),
    ),
  );
  document.documentElement.dataset.exportReady = 'true';
}

void renderAll().catch(error => {
  document.documentElement.dataset.exportError = error instanceof Error ? error.message : String(error);
});
