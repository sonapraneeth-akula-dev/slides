import { magnifierTransformCss, type MagnifierViewport } from './magnifier';
import { overlayMode, renderInk, renderStage, type PointerPosition, type Snapshot } from './render';
import { resolveTransition, type TransitionPreset } from './slide-options';

export interface StageTransitionMemory {
  readonly sessionId: string;
  readonly slideId: string;
  readonly slideIndex: number;
}

export interface StageTransitionPlan {
  readonly active: boolean;
  readonly preset: TransitionPreset;
  readonly direction: 'forward' | 'backward';
}

const previousStageState = new WeakMap<HTMLElement, StageTransitionMemory>();

export function computeStageTransition(
  previous: StageTransitionMemory | undefined,
  next: StageTransitionMemory & { readonly preset: TransitionPreset; readonly reducedMotion: boolean },
): StageTransitionPlan {
  const direction: 'forward' | 'backward' = previous && next.slideIndex < previous.slideIndex ? 'backward' : 'forward';
  const changedSlide = Boolean(previous && previous.sessionId === next.sessionId && previous.slideId !== next.slideId);
  const active = changedSlide && !next.reducedMotion && next.preset !== 'none' && next.preset !== 'cut';
  return { active, preset: next.preset, direction };
}

export function drawPointer(laser: HTMLElement | null, pointer: PointerPosition | null | undefined): void {
  if (!laser) return;
  if (!pointer || !Number.isFinite(pointer.x) || !Number.isFinite(pointer.y) ||
      pointer.x < 0 || pointer.x > 1 || pointer.y < 0 || pointer.y > 1) {
    laser.hidden = true;
    return;
  }
  laser.hidden = false;
  laser.style.left = `${pointer.x * 100}%`;
  laser.style.top = `${pointer.y * 100}%`;
}

export function drawViewport(
  stage: HTMLElement,
  ink: SVGSVGElement,
  frame: HTMLElement,
  viewport: MagnifierViewport | null | undefined,
): void {
  const transform = magnifierTransformCss(viewport);
  if (transform) {
    frame.dataset.zoomed = 'true';
    stage.style.transformOrigin = '0 0';
    stage.style.transform = transform;
    ink.style.transformOrigin = '0 0';
    ink.style.transform = transform;
  } else {
    delete frame.dataset.zoomed;
    stage.style.removeProperty('transform-origin');
    stage.style.removeProperty('transform');
    ink.style.removeProperty('transform-origin');
    ink.style.removeProperty('transform');
  }
}

export async function drawStage(
  snapshot: Snapshot, stage: HTMLElement, ink: SVGSVGElement, mask: HTMLElement, frame: HTMLElement, laser?: HTMLElement | null,
): Promise<void> {
  const slide = snapshot.stage.slides.find(item => item.id === snapshot.slideId);
  const preset = resolveTransition(slide?.transition, snapshot.stage.master?.transition);
  const previous = previousStageState.get(stage);
  const reducedMotion = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const currentMemory: StageTransitionMemory = {
    sessionId: snapshot.sessionId,
    slideId: snapshot.slideId,
    slideIndex: slide?.index ?? 0,
  };
  const transition = computeStageTransition(previous, { ...currentMemory, preset, reducedMotion });
  previousStageState.set(stage, currentMemory);
  await renderStage(stage, snapshot.stage, slide, snapshot.step);
  frame.dataset.transition = preset;
  if (transition.active) {
    stage.dataset.transitionRun = `${transition.preset}-${transition.direction}`;
    stage.style.animation = 'none';
    void stage.offsetWidth;
    stage.style.removeProperty('animation');
  } else {
    delete stage.dataset.transitionRun;
  }
  const mode = overlayMode(snapshot.overlay?.mode);
  mask.hidden = mode === 'normal';
  mask.dataset.mode = mode;
  mask.textContent = mode === 'blackout' ? 'Blackout' : '';
  frame.dataset.mode = mode;
  renderInk(ink, snapshot.overlay?.strokes || [], snapshot.slideId, snapshot.step, snapshot.stage.master?.aspectRatio);
  drawViewport(stage, ink, frame, snapshot.overlay?.viewport);
  if (laser) drawPointer(laser, snapshot.overlay?.laser);
}

export function isNewSnapshot(previous: Snapshot | null, next: Snapshot): boolean {
  return !previous || previous.sessionId !== next.sessionId || next.sequence > previous.sequence;
}
