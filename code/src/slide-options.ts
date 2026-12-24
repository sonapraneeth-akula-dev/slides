export const layouts = [
  'title-content', 'two-columns', 'three-columns', 'picture-text', 'blank',
  'title-image-left', 'title-image-right', 'image-full'
] as const;

export const backgroundStyles = ['solid', 'gradient', 'band', 'dots', 'grid'] as const;
export type BackgroundStyle = typeof backgroundStyles[number];

export const transitionPresets = ['none', 'fade', 'slide', 'push', 'morph', 'cut'] as const;
export type TransitionPreset = typeof transitionPresets[number];

export const revealEffects = ['none', 'fade-up', 'scale', 'highlight'] as const;
export type RevealEffect = typeof revealEffects[number];

export const textDirections = ['ltr', 'rtl', 'auto'] as const;
export type TextDirection = typeof textDirections[number];

export function resolveTextDirection(slideDir: unknown, masterDir?: unknown): TextDirection {
  if (typeof slideDir === 'string' && textDirections.includes(slideDir as TextDirection)) {
    return slideDir as TextDirection;
  }
  if (typeof masterDir === 'string' && textDirections.includes(masterDir as TextDirection)) {
    return masterDir as TextDirection;
  }
  return 'ltr';
}

export function resolveTransition(slideTransition: unknown, masterTransition?: unknown): TransitionPreset {
  if (typeof slideTransition === 'string' && transitionPresets.includes(slideTransition as TransitionPreset)) {
    return slideTransition as TransitionPreset;
  }
  if (typeof masterTransition === 'string' && transitionPresets.includes(masterTransition as TransitionPreset)) {
    return masterTransition as TransitionPreset;
  }
  return 'none';
}

export const aspectRatios = ['16:9', '16:10', '4:3', 'A4', 'Letter'] as const;
export type AspectRatio = typeof aspectRatios[number];

export interface AspectRatioSpec {
  readonly label: string;
  readonly cssRatio: string;
  readonly numericRatio: number;
  readonly widthPx: number;
  readonly heightPx: number;
  readonly viewBoxHeight: number;
}

export const aspectRatioSpecs: Record<AspectRatio, AspectRatioSpec> = {
  '16:9': { label: 'Widescreen (16:9)', cssRatio: '16 / 9', numericRatio: 16 / 9, widthPx: 1280, heightPx: 720, viewBoxHeight: 562.5 },
  '16:10': { label: 'Widescreen (16:10)', cssRatio: '16 / 10', numericRatio: 1.6, widthPx: 1280, heightPx: 800, viewBoxHeight: 625 },
  '4:3': { label: 'Standard (4:3)', cssRatio: '4 / 3', numericRatio: 4 / 3, widthPx: 1200, heightPx: 900, viewBoxHeight: 750 },
  'A4': { label: 'A4 Landscape', cssRatio: '297 / 210', numericRatio: 297 / 210, widthPx: 1123, heightPx: 794, viewBoxHeight: 707.07 },
  'Letter': { label: 'US Letter Landscape', cssRatio: '11 / 8.5', numericRatio: 11 / 8.5, widthPx: 1056, heightPx: 816, viewBoxHeight: 772.73 },
};

export function resolveAspectRatio(raw: unknown): AspectRatioSpec {
  if (typeof raw === 'string' && Object.hasOwn(aspectRatioSpecs, raw)) {
    return aspectRatioSpecs[raw as AspectRatio];
  }
  return aspectRatioSpecs['16:9'];
}

export const themeNames = [
  'signal', 'paper', 'midnight', 'forest',
  'slate', 'sand', 'ocean', 'ember', 'mono', 'nord', 'solar', 'rose', 'cobalt', 'emerald'
] as const;
export type ThemeName = typeof themeNames[number];

export interface ThemePalette {
  readonly surface: string;
  readonly text: string;
  readonly accent: string;
  readonly muted: string;
}

export const themePresets: Record<ThemeName, ThemePalette> = {
  signal: { surface: '#ffffff', text: '#1b1f24', accent: '#2563eb', muted: '#5b6470' },
  paper: { surface: '#fbf7ef', text: '#2b2620', accent: '#b4532a', muted: '#7a6f60' },
  midnight: { surface: '#0f172a', text: '#e2e8f0', accent: '#38bdf8', muted: '#94a3b8' },
  forest: { surface: '#f1f6f0', text: '#1d2b1f', accent: '#2f7d4a', muted: '#5d6f60' },
  slate: { surface: '#18181b', text: '#f4f4f5', accent: '#60a5fa', muted: '#a1a1aa' },
  sand: { surface: '#f7f3eb', text: '#231f1a', accent: '#9a3412', muted: '#5c5346' },
  ocean: { surface: '#f0f7fa', text: '#0f2937', accent: '#0369a1', muted: '#476273' },
  ember: { surface: '#1c1512', text: '#f5ebe6', accent: '#fb923c', muted: '#bcaaa0' },
  mono: { surface: '#111111', text: '#f5f5f5', accent: '#e5e5e5', muted: '#a3a3a3' },
  nord: { surface: '#1e2430', text: '#eceff4', accent: '#88c0d0', muted: '#a5b1c2' },
  solar: { surface: '#fdf6e3', text: '#1f2d32', accent: '#a84300', muted: '#52676f' },
  rose: { surface: '#fcf5f7', text: '#2a1620', accent: '#be123c', muted: '#6b4c59' },
  cobalt: { surface: '#0b192c', text: '#e6f0ff', accent: '#4da3ff', muted: '#9cb3cf' },
  emerald: { surface: '#0c1f1a', text: '#e6f5f0', accent: '#34d399', muted: '#94b8ab' },
};

const darkThemeSet = new Set<string>(['midnight', 'slate', 'ember', 'mono', 'nord', 'cobalt', 'emerald']);

export function isDarkTheme(theme: string): boolean {
  return darkThemeSet.has(theme);
}

export const metadataPositions = [
  'TopLeft', 'TopCenter', 'TopRight', 'BottomLeft', 'BottomCenter', 'BottomRight'
] as const;
export type MetadataKey = `metadata${typeof metadataPositions[number]}`;
export const metadataValues = ['none', 'slideNumber', 'deckTitle', 'slideTitle', 'footer', 'logo'] as const;

export interface DocumentMeta {
  readonly author?: string;
  readonly date?: string;
  readonly description?: string;
  readonly tags?: readonly string[];
}

export const typographySpacingSpecs = {
  lineHeight: { min: 1, max: 2.4 },
  paragraphGap: { min: 0, max: 3 },
  letterSpacing: { min: -0.1, max: 0.3 },
} as const;

export type TypographySpacingKey = keyof typeof typographySpacingSpecs;

export function parseTypographySpacing(key: TypographySpacingKey, raw: unknown): number | null {
  const num = typeof raw === 'number'
    ? raw
    : typeof raw === 'string' && raw.trim() !== ''
      ? Number(raw)
      : Number.NaN;
  const spec = typographySpacingSpecs[key];
  if (!Number.isFinite(num) || num < spec.min || num > spec.max) return null;
  return num;
}
