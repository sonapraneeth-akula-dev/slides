export interface MagnifierViewport {
  readonly zoom: number;
  readonly panX: number;
  readonly panY: number;
}

export const MIN_MAGNIFIER_ZOOM = 1;
export const MAX_MAGNIFIER_ZOOM = 4;

export const DEFAULT_MAGNIFIER_VIEWPORT: MagnifierViewport = {
  zoom: 1,
  panX: 0.5,
  panY: 0.5,
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

export function parseMagnifierViewport(raw: unknown): MagnifierViewport | null {
  if (raw === null || raw === undefined) return DEFAULT_MAGNIFIER_VIEWPORT;
  if (typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.zoom !== 'number' || typeof obj.panX !== 'number' || typeof obj.panY !== 'number') return null;
  if (!Number.isFinite(obj.zoom) || !Number.isFinite(obj.panX) || !Number.isFinite(obj.panY)) return null;
  if (obj.zoom < MIN_MAGNIFIER_ZOOM || obj.zoom > MAX_MAGNIFIER_ZOOM) return null;
  if (obj.panX < 0 || obj.panX > 1 || obj.panY < 0 || obj.panY > 1) return null;
  if (obj.zoom <= 1.001) return DEFAULT_MAGNIFIER_VIEWPORT;
  return {
    zoom: round3(obj.zoom),
    panX: round3(obj.panX),
    panY: round3(obj.panY),
  };
}

export function stepMagnifierZoom(
  current: MagnifierViewport,
  deltaZoom: number,
  focal?: { readonly x: number; readonly y: number },
): MagnifierViewport {
  const nextZoom = clamp(round3(current.zoom + deltaZoom), MIN_MAGNIFIER_ZOOM, MAX_MAGNIFIER_ZOOM);
  if (nextZoom <= 1.01) return DEFAULT_MAGNIFIER_VIEWPORT;
  const blend = focal ? 0.35 : 0;
  const panX = focal ? clamp(round3(current.panX * (1 - blend) + clamp(focal.x, 0, 1) * blend), 0, 1) : current.panX;
  const panY = focal ? clamp(round3(current.panY * (1 - blend) + clamp(focal.y, 0, 1) * blend), 0, 1) : current.panY;
  return { zoom: nextZoom, panX, panY };
}

export function panMagnifier(current: MagnifierViewport, deltaPanX: number, deltaPanY: number): MagnifierViewport {
  if (current.zoom <= 1.001) return DEFAULT_MAGNIFIER_VIEWPORT;
  return {
    zoom: current.zoom,
    panX: clamp(round3(current.panX + deltaPanX), 0, 1),
    panY: clamp(round3(current.panY + deltaPanY), 0, 1),
  };
}

export function magnifierTransformCss(viewport: MagnifierViewport | null | undefined): string {
  if (!viewport || !Number.isFinite(viewport.zoom) || viewport.zoom <= 1.001) return '';
  const zoom = clamp(viewport.zoom, MIN_MAGNIFIER_ZOOM, MAX_MAGNIFIER_ZOOM);
  const panX = clamp(Number.isFinite(viewport.panX) ? viewport.panX : 0.5, 0, 1);
  const panY = clamp(Number.isFinite(viewport.panY) ? viewport.panY : 0.5, 0, 1);
  const txPct = -((zoom - 1) * panX * 100);
  const tyPct = -((zoom - 1) * panY * 100);
  return `translate(${txPct.toFixed(2)}%, ${tyPct.toFixed(2)}%) scale(${zoom.toFixed(3)})`;
}
