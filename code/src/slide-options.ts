import data from './data/slide-options.json';

export const layouts = data.layouts as unknown as readonly [
  'title-content', 'two-columns', 'three-columns', 'picture-text', 'blank',
  'title-image-left', 'title-image-right', 'image-full'
];

export type BackgroundStyle = 'solid' | 'gradient' | 'band' | 'dots' | 'grid';
export const backgroundStyles = data.backgroundStyles as readonly BackgroundStyle[];

export type TransitionPreset = 'none' | 'fade' | 'slide' | 'push' | 'morph' | 'cut';
export const transitionPresets = data.transitionPresets as readonly TransitionPreset[];

export type RevealEffect = 'none' | 'fade-up' | 'scale' | 'highlight';
export const revealEffects = data.revealEffects as readonly RevealEffect[];

export type TextDirection = 'ltr' | 'rtl' | 'auto';
export const textDirections = data.textDirections as readonly TextDirection[];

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

export type AspectRatio = keyof typeof data.aspectRatios;
export const aspectRatios = Object.keys(data.aspectRatios) as readonly AspectRatio[];

export interface AspectRatioSpec {
  readonly label: string;
  readonly cssRatio: string;
  readonly numericRatio: number;
  readonly widthPx: number;
  readonly heightPx: number;
  readonly viewBoxHeight: number;
}

export const aspectRatioSpecs: Record<AspectRatio, AspectRatioSpec> = data.aspectRatios;

export function resolveAspectRatio(raw: unknown): AspectRatioSpec {
  if (typeof raw === 'string' && Object.hasOwn(aspectRatioSpecs, raw)) {
    return aspectRatioSpecs[raw as AspectRatio];
  }
  return aspectRatioSpecs['16:9'];
}

export type ThemeName = keyof typeof data.themes;
export const themeNames = Object.keys(data.themes) as readonly ThemeName[];

export interface ThemePalette {
  readonly surface: string;
  readonly text: string;
  readonly accent: string;
  readonly muted: string;
}

export const themePresets = Object.fromEntries(
  Object.entries(data.themes).map(([name, { surface, text, accent, muted }]) => [name, { surface, text, accent, muted }]),
) as Record<ThemeName, ThemePalette>;

const darkThemeSet = new Set<string>(
  Object.entries(data.themes).filter(([, theme]) => 'dark' in theme).map(([name]) => name),
);
export function isDarkTheme(theme: string): boolean {
  return darkThemeSet.has(theme);
}

export const metadataPositions = data.metadataPositions as unknown as readonly [
  'TopLeft', 'TopCenter', 'TopRight', 'BottomLeft', 'BottomCenter', 'BottomRight'
];
export type MetadataKey = `metadata${typeof metadataPositions[number]}`;
export const metadataValues = data.metadataValues as unknown as readonly [
  'none', 'slideNumber', 'deckTitle', 'slideTitle', 'footer', 'logo'
];
export interface DocumentMeta {
  readonly author?: string;
  readonly date?: string;
  readonly description?: string;
  readonly tags?: readonly string[];
}

export const typographySpacingSpecs = data.typographySpacing;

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
