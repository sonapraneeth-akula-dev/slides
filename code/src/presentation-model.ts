import type { LiveParkingNote, SlideComment } from './comments';
import type { Compilation, Deck as SourceDeck, Diagnostic as SourceDiagnostic, Slide as SourceSlide, SlideItem } from './deck';
import type { Deck, Slide, Snapshot, Stroke } from './render';

function content(items: SlideItem[], step: number, slot = ''): string {
  return items.filter(item => item.step === step && item.slot === slot).map(item => item.text).join('\n').trim();
}

function slide(
  source: Pick<SourceSlide, 'id' | 'parent' | 'index' | 'layout' | 'items' | 'reveals' | 'metadata'> & {
    section?: string; title?: string; hideTitle?: boolean; hidden?: boolean; theme?: string; background?: string;
    backgroundImage?: string; backgroundScrim?: number; transition?: string; duration?: number; dir?: string;
    lineHeight?: number; paragraphGap?: number; letterSpacing?: number; eyebrow?: string; subtitle?: string;
    accentBar?: string; revealEffects?: Record<number, string>; comments?: SlideComment[];
  },
  includeComments = false,
): Slide {
  const slots: Record<string, string> = {};
  for (const item of source.items) if (item.slot) slots[item.slot] = content(source.items, 0, item.slot);
  return {
    id: source.id, parent: source.parent ?? undefined, index: source.index, layout: source.layout,
    section: source.section, metadata: source.metadata,
    ...(source.title ? { title: source.title } : {}),
    ...(source.hideTitle ? { hideTitle: true } : {}),
    ...(source.hidden ? { hidden: true } : {}),
    ...(source.theme ? { theme: source.theme } : {}),
    ...(source.background ? { background: source.background } : {}),
    ...(source.backgroundImage ? { backgroundImage: source.backgroundImage } : {}),
    ...(source.backgroundScrim !== undefined ? { backgroundScrim: source.backgroundScrim } : {}),
    ...(source.transition ? { transition: source.transition } : {}),
    ...(source.duration !== undefined ? { duration: source.duration } : {}),
    ...(source.dir ? { dir: source.dir } : {}),
    ...(source.lineHeight !== undefined ? { lineHeight: source.lineHeight } : {}),
    ...(source.paragraphGap !== undefined ? { paragraphGap: source.paragraphGap } : {}),
    ...(source.letterSpacing !== undefined ? { letterSpacing: source.letterSpacing } : {}),
    ...(source.eyebrow ? { eyebrow: source.eyebrow } : {}),
    ...(source.subtitle ? { subtitle: source.subtitle } : {}),
    ...(source.accentBar ? { accentBar: source.accentBar } : {}),
    ...(source.revealEffects ? { revealEffects: source.revealEffects } : {}),
    ...(includeComments && source.comments?.length ? { comments: source.comments } : {}),
    body: content(source.items, 0),
    slots,
    reveals: Array.from({ length: source.reveals }, (_, index) => content(source.items, index + 1)),
  };
}

export function renderDeck(source: SourceDeck, assetBase?: string, includeComments = false): Deck {
  return {
    schemaVersion: 1, title: source.title, ...(source.docMeta ? { docMeta: source.docMeta } : {}),
    theme: String(source.master.theme ?? 'signal'),
    master: source.master, slides: source.slides.map(s => slide(s, includeComments)),
    order: source.slides.map(slide => slide.id),
    ...(assetBase ? { assetBase } : {}),
  };
}

export interface Diagnostic extends SourceDiagnostic {
  severity: 'error';
  sourceSpan: { start: number; end: number };
}

export function renderDiagnostics(source: string, diagnostics: SourceDiagnostic[]): Diagnostic[] {
  const lines = source.split(/\r?\n/);
  return diagnostics.map(item => {
    const line = Math.min(Math.max(item.line, 1), lines.length);
    const start = lines.slice(0, line - 1).reduce((n, text) => n + text.length + 1, 0) + Math.max(0, item.column - 1);
    return { ...item, severity: 'error', sourceSpan: { start, end: start + lines[line - 1].length } };
  });
}

export function renderCompilation(source: string, compilation: Compilation, assetBase?: string) {
  return {
    deck: compilation.deck ? renderDeck(compilation.deck, assetBase) : null,
    diagnostics: renderDiagnostics(source, compilation.diagnostics),
  };
}

export type ProjectedStageSlide = Pick<SourceSlide, 'id' | 'index' | 'layout' | 'reveals' | 'metadata'> & {
  section?: string;
  title?: string;
  hideTitle?: boolean;
  theme?: string;
  background?: string;
  backgroundImage?: string;
  backgroundScrim?: number;
  transition?: string;
  duration?: number;
  dir?: string;
  lineHeight?: number;
  paragraphGap?: number;
  letterSpacing?: number;
  eyebrow?: string;
  subtitle?: string;
  accentBar?: string;
  revealEffects?: Record<number, string>;
  items: Array<Pick<SlideItem, 'text' | 'step' | 'slot'>>;
};

export interface PublicState {
  schemaVersion: number;
  sessionId: string;
  sequence: number;
  slideId: string;
  step: number;
  stage: {
    title: string;
    master: Record<string, unknown>;
    total: number;
    slide: ProjectedStageSlide;
    zoomSlides?: ProjectedStageSlide[];
  };
  overlay: {
    marks: Array<{ slideId: string; step: number; tool: 'pen' | 'highlight'; color: string; width: number; points: Array<{ x: number; y: number }> }>;
    canRedo?: boolean;
    blackout: boolean;
    canvas: boolean;
    laser?: { x: number; y: number } | null;
    viewport?: { zoom: number; panX: number; panY: number } | null;
  };
}

export interface PrivateState extends PublicState {
  id: string;
  deck: SourceDeck;
  notes: Record<string, string[]>;
  parkingLot?: LiveParkingNote[];
  localKey: string;
  started: number;
  returnSlideId?: string | null;
  hasMarks?: boolean;
  hasSavedMarks?: boolean;
}

function overlay(state: PublicState): Snapshot['overlay'] {
  const strokes: Stroke[] = state.overlay.marks.map(mark => ({
    ...mark, tool: mark.tool === 'highlight' ? 'highlighter' : 'pen',
  }));
  return {
    strokes,
    ...(state.overlay.canRedo ? { canRedo: true } : {}),
    mode: state.overlay.blackout ? 'blackout' : state.overlay.canvas ? 'canvas' : 'normal',
    laser: state.overlay.laser ?? null,
    viewport: state.overlay.viewport ?? null,
  };
}

export function publicSnapshot(state: PublicState, assetBase?: string): Snapshot {
  const current = state.stage.slide;
  const slideContent = slide({
    ...current, parent: null, items: current.items.map(item => ({ ...item, line: 0 })),
  });
  const extraZoomSlides = (state.stage.zoomSlides ?? []).map(zs => slide({
    ...zs, parent: null, items: zs.items.map(item => ({ ...item, line: 0 })),
  }));
  return {
    schemaVersion: state.schemaVersion, sessionId: state.sessionId, sequence: state.sequence,
    slideId: state.slideId, step: state.step,
    stage: {
      title: state.stage.title, master: state.stage.master,
      theme: String(state.stage.master.theme ?? 'signal'), total: state.stage.total,
      slides: [slideContent, ...extraZoomSlides],
      ...(assetBase ? { assetBase } : {}),
    },
    overlay: overlay(state), ended: false,
  };
}

export function presenterSession(state: PrivateState, assetBase?: string) {
  const deck = renderDeck(state.deck, assetBase, true);
  return {
    sessionId: state.id, localKey: state.localKey,
    returnSlideId: state.returnSlideId ?? null,
    hasMarks: state.hasMarks === true,
    hasSavedMarks: state.hasSavedMarks === true,
    parkingLot: state.parkingLot ?? [],
    snapshot: {
      schemaVersion: state.schemaVersion, sessionId: state.id, sequence: state.sequence,
      slideId: state.slideId, step: state.step, stage: deck,
      overlay: overlay(state), ended: false,
    } satisfies Snapshot,
    notes: Object.fromEntries(Object.entries(state.notes).map(([id, lines]) => [id, lines.join('\n')])),
  };
}
