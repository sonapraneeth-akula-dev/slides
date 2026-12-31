import { derived, getCatalog, live, type CatalogMap } from './runtime-data';

type OptionsData = CatalogMap['slide-options'];
const data = (): OptionsData => getCatalog('slide-options');

export const layouts = live(() => data().layouts) as unknown as readonly [
  'title-content', 'two-columns', 'three-columns', 'picture-text', 'blank',
  'title-image-left', 'title-image-right', 'image-full'
];

export type BackgroundStyle = 'solid' | 'gradient' | 'band' | 'dots' | 'grid';
export const backgroundStyles = live(() => data().backgroundStyles) as readonly BackgroundStyle[];

export type TransitionPreset = 'none' | 'fade' | 'slide' | 'push' | 'morph' | 'cut';
export const transitionPresets = live(() => data().transitionPresets) as readonly TransitionPreset[];

export type RevealEffect = 'none' | 'fade-up' | 'scale' | 'highlight';
export const revealEffects = live(() => data().revealEffects) as readonly RevealEffect[];

export type TextDirection = 'ltr' | 'rtl' | 'auto';
export const textDirections = live(() => data().textDirections) as readonly TextDirection[];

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

export type AspectRatio = keyof OptionsData['aspectRatios'];
const aspectRatioKeys = derived(() => data().aspectRatios, (specs) => Object.keys(specs) as AspectRatio[]);
export const aspectRatios: readonly AspectRatio[] = live(aspectRatioKeys);

export interface AspectRatioSpec {
  readonly label: string;
  readonly cssRatio: string;
  readonly numericRatio: number;
  readonly widthPx: number;
  readonly heightPx: number;
  readonly viewBoxHeight: number;
}

export const aspectRatioSpecs: Record<AspectRatio, AspectRatioSpec> = live(() => data().aspectRatios);

export function resolveAspectRatio(raw: unknown): AspectRatioSpec {
  const specs = data().aspectRatios;
  if (typeof raw === 'string' && Object.hasOwn(specs, raw)) {
    return specs[raw as AspectRatio];
  }
  return specs['16:9'];
}

export type ThemeName = keyof OptionsData['themes'];
const themeNameList = derived(() => data().themes, (themes) => Object.keys(themes) as ThemeName[]);
export const themeNames: readonly ThemeName[] = live(themeNameList);

export interface ThemePalette {
  readonly surface: string;
  readonly text: string;
  readonly accent: string;
  readonly muted: string;
}

const palettes = derived(() => data().themes, (themes) => Object.fromEntries(
  Object.entries(themes).map(([name, { surface, text, accent, muted }]) => [name, { surface, text, accent, muted }]),
) as Record<ThemeName, ThemePalette>);
export const themePresets: Record<ThemeName, ThemePalette> = live(palettes);

const darkThemeSet = derived(() => data().themes, (themes) => new Set<string>(
  Object.entries(themes).filter(([, theme]) => 'dark' in theme).map(([name]) => name),
));
export function isDarkTheme(theme: string): boolean {
  return darkThemeSet().has(theme);
}

export const metadataPositions = live(() => data().metadataPositions) as unknown as readonly [
  'TopLeft', 'TopCenter', 'TopRight', 'BottomLeft', 'BottomCenter', 'BottomRight'
];
export type MetadataKey = `metadata${typeof metadataPositions[number]}`;
export const metadataValues = live(() => data().metadataValues) as unknown as readonly [
  'none', 'slideNumber', 'deckTitle', 'slideTitle', 'footer', 'logo'
];
export interface DocumentMeta {
  readonly author?: string;
  readonly date?: string;
  readonly description?: string;
  readonly tags?: readonly string[];
}

export const typographySpacingSpecs = live(() => data().typographySpacing);

export type TypographySpacingKey = keyof OptionsData['typographySpacing'];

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
