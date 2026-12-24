import YAML from 'yaml';
import { aspectRatios, backgroundStyles, layouts, metadataPositions, metadataValues, parseTypographySpacing, revealEffects, textDirections, themeNames, transitionPresets, typographySpacingSpecs, type AspectRatio, type BackgroundStyle, type DocumentMeta, type RevealEffect, type TextDirection, type TransitionPreset, type TypographySpacingKey } from './slide-options';
import { validFontFamily } from './font-family';
import { type SlideComment } from './comments';
import { parseChartLinkedAsset } from './fence-validation';
import { parseSlideDuration } from './kiosk';
import { parseAssetReference, parseAudioAssetReference, parseFontAssetReference, parseIslandAssetReference, parseVideoAssetReference, sampleImageReference } from './sample-image-reference';
import { extractZoomDirectives, resolveZoomTargetSlide } from './slide-zoom';

export { layouts, type DocumentMeta };
export type Layout = typeof layouts[number];
export interface Diagnostic { line: number; column: number; message: string }
export interface SlideItem { text: string; line: number; step: number; slot: string }
export interface Slide {
  id: string; parent: string | null; title: string; number: string; index: number;
  layout: Layout; section?: string; hideTitle?: boolean; hidden?: boolean; theme?: string;
  background?: BackgroundStyle; backgroundImage?: string; backgroundScrim?: number;
  transition?: TransitionPreset;
  duration?: number;
  dir?: TextDirection;
  lineHeight?: number; paragraphGap?: number; letterSpacing?: number;
  eyebrow?: string; subtitle?: string; accentBar?: string;
  metadata: Record<string, string>; items: SlideItem[]; notes: string[]; comments: SlideComment[]; reveals: number;
  revealEffects?: Record<number, RevealEffect>;
}
export interface Deck { title: string; docMeta?: DocumentMeta; master: Record<string, unknown>; slides: Slide[] }
export interface Compilation { deck: Deck | null; diagnostics: Diagnostic[] }

const attr = /^([a-zA-Z][\w-]*)="([^"]*)"$/;
const slideId = /^[A-Za-z][\w-]*$/;
const themes = new Set<string>(themeNames);
const colors = new Set(['surface', 'text', 'accent', 'muted']);
const fonts = new Set(['headingFont', 'bodyFont', 'codeFont']);
const fontFiles = new Set(['headingFontFile', 'bodyFontFile', 'codeFontFile']);
const sizes = new Set(['headingSize', 'bodySize', 'codeSize']);
const metadataKeys = new Set(metadataPositions.map(position => `metadata${position}`));
const allowedMetadata = new Set(metadataValues);
const insets = new Set(['marginTop', 'marginRight', 'marginBottom', 'marginLeft', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft']);
// Built-in static components (rendered in render.ts); any other tag remains rejected as executable JSX/HTML.
const staticComponents = /<\/?(?:Banner|Box|Cards|Card|Col|Callout|Flow|Lane|Steps|StepItem|Step|Panels|Panel|Split|Stack|SectionLabel|BadgeList|BadgeRow|Table)(?:\s+[a-z]+="[^"<{}]*")*\s*>|<(?:Arrow|Stat|Icon|SlideZoom|SectionZoom|Audio|Video|Sandbox)(?:\s+[a-z]+="[^"<{}]*")+?\s*\/>|<Mark(?:\s+note="[^"<{}]*")?\s*>|<\/Mark>|<Status(?:\s+tone="[^"<{}]*")?\s*>|<\/Status>|<Badge(?:\s+tone="[^"<{}]*")?\s*>|<\/Badge>/g;

function attributes(raw: string): Record<string, string> | null {
  const result: Record<string, string> = {};
  let rest = raw.trim();
  while (rest) {
    const match = /^([a-zA-Z][\w-]*="[^"]*")(?:\s+|$)/.exec(rest);
    if (!match) return null;
    const pair = attr.exec(match[1]);
    if (!pair || Object.hasOwn(result, pair[1])) return null;
    result[pair[1]] = pair[2];
    rest = rest.slice(match[0].length);
  }
  return result;
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function outsideMath(line: string, state: { block: boolean }): string {
  let plain = '';
  for (let i = 0; i < line.length;) {
    if (line.startsWith('$$', i)) { state.block = !state.block; i += 2; continue; }
    if (state.block) { i++; continue; }
    if (line[i] === '$') {
      const closing = line.indexOf('$', i + 1);
      if (closing >= 0) { i = closing + 1; continue; }
    }
    plain += line[i++];
  }
  return plain;
}

export function compileDeck(source: string, filenameTitle?: string): Compilation {
  const diagnostics: Diagnostic[] = [];
  const fail = (line: number, message: string, column = 1) => diagnostics.push({ line, column, message });
  if (typeof source !== 'string' || source.length > 2_000_000) {
    return { deck: null, diagnostics: [{ line: 1, column: 1, message: 'Source must be text under 2 MB' }] };
  }
  const lines = source.split(/\r?\n/);
  let start = 0;
  let metadata: Record<string, unknown> = {};
  if (lines[0]?.trim() === '---') {
    const end = lines.findIndex((line, index) => index > 0 && line.trim() === '---');
    if (end < 0) fail(1, 'Unclosed YAML frontmatter');
    else {
      const doc = YAML.parseDocument(lines.slice(1, end).join('\n'), { uniqueKeys: true });
      for (const error of doc.errors) fail(2 + (error.linePos?.[0]?.line ?? 1) - 1, error.message);
      const parsed: unknown = doc.toJS();
      if (record(parsed)) metadata = parsed;
      else fail(2, 'Frontmatter must be a mapping');
      start = end + 1;
    }
  }
  const config = metadata.slides;
  const options = record(config) ? config : {};
  if (config !== undefined && !record(config)) fail(2, 'slides must be a mapping');
  if (options.formatVersion !== undefined && options.formatVersion !== 1) fail(2, 'Only formatVersion 1 is supported');
  if (options.title !== undefined && typeof options.title !== 'string') fail(2, 'slides.title must be text');
  if (options.author !== undefined && (typeof options.author !== 'string' || options.author.length > 120 || /[\r\n]/.test(options.author))) {
    fail(2, 'slides.author must be single-line text up to 120 characters');
  }
  const rawDate = options.date instanceof Date && !Number.isNaN(options.date.getTime())
    ? options.date.toISOString().slice(0, 10)
    : options.date;
  if (rawDate !== undefined && (typeof rawDate !== 'string' || rawDate.length > 40 || /[\r\n]/.test(rawDate))) {
    fail(2, 'slides.date must be single-line text up to 40 characters');
  }
  if (options.description !== undefined && (typeof options.description !== 'string' || options.description.length > 300 || /[\r\n]/.test(options.description))) {
    fail(2, 'slides.description must be single-line text up to 300 characters');
  }
  if (options.tags !== undefined && (!Array.isArray(options.tags) || options.tags.length > 12 ||
      !options.tags.every(tag => typeof tag === 'string' && tag.trim().length >= 1 && tag.trim().length <= 40 && !/[\r\n]/.test(tag)))) {
    fail(2, 'slides.tags must be up to 12 strings of 1–40 characters');
  }
  const parsedDocMeta: DocumentMeta = {
    ...(typeof options.author === 'string' && options.author.trim() ? { author: options.author.trim() } : {}),
    ...(typeof rawDate === 'string' && rawDate.trim() ? { date: rawDate.trim() } : {}),
    ...(typeof options.description === 'string' && options.description.trim() ? { description: options.description.trim() } : {}),
    ...(Array.isArray(options.tags) && options.tags.length
      ? { tags: options.tags.filter((tag): tag is string => typeof tag === 'string').map(tag => tag.trim()).filter(Boolean) }
      : {}),
  };
  const hasDocMeta = Object.keys(parsedDocMeta).length > 0;
  const master = record(options.master) ? options.master : {};
  if (options.master !== undefined && !record(options.master)) fail(2, 'slides.master must be a mapping');
  const theme = master.theme ?? 'signal';
  if (typeof theme !== 'string' || !themes.has(theme)) fail(2, 'Unknown master theme');
  for (const [key, value] of Object.entries(master)) {
    if (key === 'theme') continue;
    if (key === 'metadata') {
      if (!record(value)) fail(2, 'slides.master.metadata must be a mapping');
      else for (const [position, assignment] of Object.entries(value)) {
        if (!metadataKeys.has(position)) fail(2, `Unknown metadata position: ${position}`);
        else if (typeof assignment !== 'string' || !allowedMetadata.has(assignment as typeof metadataValues[number])) fail(2, `Invalid metadata for ${position}`);
        if (Object.hasOwn(master, position)) fail(2, `Duplicate metadata position: ${position}`);
      }
    } else if (colors.has(key) && (typeof value !== 'string' || !/^#[\da-fA-F]{6}$/.test(value))) fail(2, `${key} must be a hex color`);
    else if (fonts.has(key) && !validFontFamily(value)) fail(2, `${key} must be a valid font family`);
    else if (fontFiles.has(key) && (typeof value !== 'string' || !parseFontAssetReference(value))) {
      fail(2, `${key} must be a relative assets/<path>.woff2, .woff, or .ttf font file`);
    }
    else if (sizes.has(key) && (typeof value !== 'number' || value < 12 || value > 120)) fail(2, `${key} must be between 12 and 120`);
    else if (Object.hasOwn(typographySpacingSpecs, key) && (typeof value !== 'number' || parseTypographySpacing(key as TypographySpacingKey, value) === null)) {
      const spec = typographySpacingSpecs[key as TypographySpacingKey];
      fail(2, `${key} must be between ${spec.min} and ${spec.max}`);
    }
    else if (insets.has(key) && (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 20)) fail(2, `${key} must be between 0 and 20 percent`);
    else if (key === 'headingPlacement' && !['left', 'center', 'right'].includes(String(value))) fail(2, 'Unknown heading placement');
    else if (key === 'aspectRatio' && (typeof value !== 'string' || !aspectRatios.includes(value as AspectRatio))) fail(2, 'Unknown aspectRatio');
    else if (key === 'transition' && (typeof value !== 'string' || !transitionPresets.includes(value as TransitionPreset))) fail(2, 'Unknown transition');
    else if (key === 'duration' && (typeof value !== 'number' || parseSlideDuration(value) === null)) fail(2, 'duration must be between 0 and 3600 seconds');
    else if (key === 'loop' && typeof value !== 'boolean') fail(2, 'loop must be boolean');
    else if (key === 'dir' && (typeof value !== 'string' || !textDirections.includes(value as TextDirection))) fail(2, 'Unknown dir (expected ltr, rtl, or auto)');
    else if (key === 'footerNumber' && typeof value !== 'boolean') fail(2, 'footerNumber must be boolean');
    else if (metadataKeys.has(key) && (typeof value !== 'string' || !allowedMetadata.has(value as typeof metadataValues[number]))) fail(2, `Invalid metadata for ${key}`);
    else if (key === 'background' && !backgroundStyles.includes(String(value) as BackgroundStyle)) fail(2, 'Unknown background');
    else if (key === 'backgroundImage' && (typeof value !== 'string' || (value !== sampleImageReference && !parseAssetReference(value)))) {
      fail(2, 'backgroundImage must be a relative assets/<path> image');
    }
    else if (key === 'backgroundScrim' && (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 0.9)) {
      fail(2, 'backgroundScrim must be a number between 0 and 0.9');
    }
    else if (key === 'backdrop' && !['off', 'drift'].includes(String(value))) fail(2, 'Unknown backdrop');
    else if (['logo', 'footer'].includes(key) && typeof value !== 'string') fail(2, `${key} must be text`);
    else if (!['logo', 'footer', 'footerNumber', 'background', 'backgroundImage', 'backgroundScrim', 'backdrop', 'headingPlacement', 'aspectRatio', 'transition', 'duration', 'loop', 'dir'].includes(key) && !Object.hasOwn(typographySpacingSpecs, key) && !insets.has(key) && !metadataKeys.has(key) && !colors.has(key) && !fonts.has(key) && !fontFiles.has(key) && !sizes.has(key)) fail(2, `Unknown master setting: ${key}`);
  }
  const effectiveMaster = { ...master };
  delete effectiveMaster.metadata;
  if (record(master.metadata)) Object.assign(effectiveMaster, master.metadata);
  const configuredLayouts = record(options.layouts) ? options.layouts : {};
  if (options.layouts !== undefined && !record(options.layouts)) fail(2, 'slides.layouts must be a mapping');
  for (const [id, layout] of Object.entries(configuredLayouts)) {
    if (!slideId.test(id) || !layouts.includes(layout as Layout)) fail(2, `Invalid layout for ${id}`);
  }

  const slides: Slide[] = [];
  let current: Slide | undefined;
  let container: 'notes' | 'comment' | 'reveal' | 'slot' | undefined;
  let activeCommentMeta: { author?: string; resolved?: boolean; lines: string[] } | undefined;
  let step = 0;
  let slot = '';
  let fence: string | undefined;
  const math = { block: false };
  const ids = new Set<string>();
  for (let i = start; i < lines.length; i++) {
    const text = lines[i];
    const trimmed = text.trim();
    const line = i + 1;
    const fenceMatch = /^(`{3,}|~{3,})/.exec(trimmed);
    if (fenceMatch) {
      if (!fence) fence = fenceMatch[1];
      else if (trimmed.startsWith(fence[0].repeat(fence.length))) fence = undefined;
    }
    if (!fence && trimmed.startsWith('::slide')) {
      if (container) fail(line, 'Close the container before the next slide');
      const match = /^::slide\{(.*)\}$/.exec(trimmed);
      const attrs = match && attributes(match[1]);
      if (!attrs || !attrs.id || !slideId.test(attrs.id) ||
          Object.keys(attrs).some(k => !['id', 'parent', 'layout', 'section', 'title', 'hideTitle', 'hidden', 'theme', 'background', 'backgroundImage', 'backgroundScrim', 'transition', 'duration', 'dir', 'lineHeight', 'paragraphGap', 'letterSpacing', 'eyebrow', 'subtitle', 'accentBar'].includes(k) && !metadataKeys.has(k))) {
        fail(line, 'Invalid slide directive (expected id, optional parent, layout, section, title, hideTitle, hidden, theme, background, backgroundImage, backgroundScrim, transition, duration, dir, lineHeight, paragraphGap, letterSpacing, eyebrow, subtitle, accentBar and metadata positions)');
        current = undefined;
        container = undefined;
        continue;
      }
      if (attrs.section !== undefined && (!attrs.section.trim() || attrs.section.length > 60 || /[{}<>]/.test(attrs.section))) {
        fail(line, 'Section must be 1–60 characters without markup');
      }
      if (attrs.title !== undefined && (!attrs.title.trim() || attrs.title.length > 120 || /[{}<>]/.test(attrs.title))) {
        fail(line, 'Slide title must be 1–120 characters without markup');
      }
      if (attrs.hideTitle !== undefined && attrs.hideTitle !== 'true' && attrs.hideTitle !== 'false') {
        fail(line, 'hideTitle must be "true" or "false"');
      }
      if (attrs.hidden !== undefined && attrs.hidden !== 'true' && attrs.hidden !== 'false') {
        fail(line, 'hidden must be "true" or "false"');
      }
      if (attrs.theme !== undefined && !themes.has(attrs.theme)) {
        fail(line, `Unknown slide theme: ${attrs.theme}`);
      }
      if (attrs.background !== undefined && !backgroundStyles.includes(attrs.background as BackgroundStyle)) {
        fail(line, `Unknown slide background: ${attrs.background}`);
      }
      if (attrs.transition !== undefined && !transitionPresets.includes(attrs.transition as TransitionPreset)) {
        fail(line, `Unknown slide transition: ${attrs.transition}`);
      }
      let parsedDuration: number | undefined;
      if (attrs.duration !== undefined) {
        const dur = parseSlideDuration(attrs.duration);
        if (dur === null) fail(line, 'Slide duration must be between 0 and 3600 seconds');
        else parsedDuration = dur;
      }
      if (attrs.dir !== undefined && !textDirections.includes(attrs.dir as TextDirection)) {
        fail(line, `Unknown slide dir: ${attrs.dir}`);
      }
      const parsedSpacing: Partial<Record<TypographySpacingKey, number>> = {};
      for (const spacingKey of ['lineHeight', 'paragraphGap', 'letterSpacing'] as const) {
        if (attrs[spacingKey] !== undefined) {
          const val = parseTypographySpacing(spacingKey, attrs[spacingKey]);
          if (val === null) {
            const spec = typographySpacingSpecs[spacingKey];
            fail(line, `Slide ${spacingKey} must be between ${spec.min} and ${spec.max}`);
          } else {
            parsedSpacing[spacingKey] = val;
          }
        }
      }
      if (attrs.backgroundImage !== undefined && attrs.backgroundImage !== 'none' &&
          attrs.backgroundImage !== sampleImageReference && !parseAssetReference(attrs.backgroundImage)) {
        fail(line, 'Slide backgroundImage must be assets/<path> or "none"');
      }
      let parsedSlideScrim: number | undefined;
      if (attrs.backgroundScrim !== undefined) {
        const num = Number(attrs.backgroundScrim);
        if (!attrs.backgroundScrim.trim() || !Number.isFinite(num) || num < 0 || num > 0.9) {
          fail(line, 'Slide backgroundScrim must be between 0 and 0.9');
        } else {
          parsedSlideScrim = num;
        }
      }
      if (attrs.accentBar !== undefined && !['teal', 'blue', 'green', 'amber', 'red'].includes(attrs.accentBar)) {
        fail(line, `Unknown slide accentBar: ${attrs.accentBar}`);
      }
      if (attrs.eyebrow !== undefined && (!attrs.eyebrow.trim() || attrs.eyebrow.length > 100 || /[{}<>]/.test(attrs.eyebrow))) {
        fail(line, 'Slide eyebrow must be 1–100 characters without markup');
      }
      if (attrs.subtitle !== undefined && (!attrs.subtitle.trim() || attrs.subtitle.length > 220 || /[{}<>]/.test(attrs.subtitle))) {
        fail(line, 'Slide subtitle must be 1–220 characters without markup');
      }
      for (const key of metadataKeys) if (attrs[key] !== undefined && !allowedMetadata.has(attrs[key] as typeof metadataValues[number])) {
        fail(line, `Invalid metadata for ${key}`);
      }
      if (ids.has(attrs.id)) fail(line, `Duplicate slide id: ${attrs.id}`);
      ids.add(attrs.id);
      const chosen = attrs.layout ?? configuredLayouts[attrs.id] ?? 'title-content';
      if (!layouts.includes(chosen as Layout)) fail(line, `Invalid slide layout: ${chosen}`);
      current = {
        id: attrs.id, parent: attrs.parent || null, title: attrs.title?.trim() || '', number: '', index: slides.length,
        layout: layouts.includes(chosen as Layout) ? chosen as Layout : 'title-content',
        section: attrs.section?.trim(),
        ...(attrs.hideTitle === 'true' ? { hideTitle: true } : {}),
        ...(attrs.hidden === 'true' ? { hidden: true } : {}),
        ...(attrs.theme ? { theme: attrs.theme } : {}),
        ...(attrs.background ? { background: attrs.background as BackgroundStyle } : {}),
        ...(attrs.backgroundImage ? { backgroundImage: attrs.backgroundImage } : {}),
        ...(parsedSlideScrim !== undefined ? { backgroundScrim: parsedSlideScrim } : {}),
        ...(attrs.transition ? { transition: attrs.transition as TransitionPreset } : {}),
        ...(parsedDuration !== undefined ? { duration: parsedDuration } : {}),
        ...(attrs.dir ? { dir: attrs.dir as TextDirection } : {}),
        ...(parsedSpacing.lineHeight !== undefined ? { lineHeight: parsedSpacing.lineHeight } : {}),
        ...(parsedSpacing.paragraphGap !== undefined ? { paragraphGap: parsedSpacing.paragraphGap } : {}),
        ...(parsedSpacing.letterSpacing !== undefined ? { letterSpacing: parsedSpacing.letterSpacing } : {}),
        ...(attrs.eyebrow?.trim() ? { eyebrow: attrs.eyebrow.trim() } : {}),
        ...(attrs.subtitle?.trim() ? { subtitle: attrs.subtitle.trim() } : {}),
        ...(attrs.accentBar ? { accentBar: attrs.accentBar } : {}),
        metadata: Object.fromEntries(Object.entries(attrs).filter(([key]) => metadataKeys.has(key))),
        items: [], notes: [], comments: [], reveals: 0
      };
      slides.push(current);
      container = undefined;
      activeCommentMeta = undefined;
      step = 0;
      slot = '';
      continue;
    }
    if (!fence && trimmed === ':::') {
      if (!container) fail(line, 'Unexpected container close');
      if (container === 'comment' && current && activeCommentMeta) {
        const joined = activeCommentMeta.lines.join('\n').trim();
        if (joined) {
          current.comments.push({
            ...(activeCommentMeta.author ? { author: activeCommentMeta.author } : {}),
            ...(activeCommentMeta.resolved ? { resolved: true } : {}),
            text: joined,
          });
        }
      }
      container = undefined; activeCommentMeta = undefined; step = 0; slot = '';
      continue;
    }
    if (!fence && trimmed.startsWith(':::')) {
      if (container) fail(line, 'Nested containers are not supported');
      const match = /^:::(notes|comment|reveal|slot)(?:\{(.*)\})?$/.exec(trimmed);
      const attrs = match && attributes(match[2] ?? '');
      if (!current || !match || !attrs ||
          (match[1] === 'notes' && Object.keys(attrs).length !== 0) ||
          (match[1] === 'comment' && (
            Object.keys(attrs).some(k => k !== 'author' && k !== 'resolved') ||
            (attrs.author !== undefined && (!attrs.author.trim() || attrs.author.length > 60 || /[{}<>]/.test(attrs.author))) ||
            (attrs.resolved !== undefined && attrs.resolved !== 'true' && attrs.resolved !== 'false')
          )) ||
          (match[1] === 'reveal' && (
            !attrs.step || !/^[1-9]\d*$/.test(attrs.step) ||
            Object.keys(attrs).some(k => k !== 'step' && k !== 'effect') ||
            (attrs.effect !== undefined && !revealEffects.includes(attrs.effect as RevealEffect))
          )) ||
          (match[1] === 'slot' && (Object.keys(attrs).join() !== 'name' || !slideId.test(attrs.name)))) {
        fail(line, 'Invalid container directive');
        continue;
      }
      container = match[1] as typeof container;
      if (container === 'comment') {
        activeCommentMeta = {
          ...(attrs.author?.trim() ? { author: attrs.author.trim() } : {}),
          ...(attrs.resolved === 'true' ? { resolved: true } : {}),
          lines: [],
        };
      }
      step = container === 'reveal' ? Number(attrs.step) : 0;
      slot = container === 'slot' ? attrs.name : '';
      if (container === 'reveal') {
        current.reveals = Math.max(current.reveals, step);
        if (attrs.effect && attrs.effect !== 'none') {
          current.revealEffects ??= {};
          current.revealEffects[step] = attrs.effect as RevealEffect;
        }
      }
      continue;
    }
    if (!current) {
      if (trimmed && !fence) fail(line, 'Content must follow a slide directive');
      continue;
    }
    const prose = fence ? '' : outsideMath(text, math).replace(/`+[^`]*`+/g, '').replace(staticComponents, '');
    if (!fence && (/<\/?[a-z][^>]*>/i.test(prose) || /\{(?:[a-z_$][\w.$]*|\.\.\.)\}/i.test(prose))) {
      fail(line, 'Executable JSX/HTML is not supported');
    }
    if (container === 'notes') current.notes.push(text);
    else if (container === 'comment') activeCommentMeta?.lines.push(text);
    else {
      if (!current.title && !container && /^#\s+/.test(trimmed)) current.title = trimmed.replace(/^#\s+/, '');
      current.items.push({ text, line, step, slot });
    }
  }
  if (fence) fail(lines.length, 'Unclosed code fence');
  if (math.block) fail(lines.length, 'Unclosed math block');
  if (container) fail(lines.length, 'Unclosed container');
  if (!slides.length) fail(1, 'Add at least one ::slide{id="..."} directive');
  for (const slide of slides) {
    if (slide.parent && !ids.has(slide.parent)) fail(slide.items[0]?.line ?? 1, `Unknown parent: ${slide.parent}`);
    if (slide.parent === slide.id) fail(slide.items[0]?.line ?? 1, `Slide ${slide.id} cannot parent itself`);
    const steps = new Set(slide.items.filter(item => item.step > 0).map(item => item.step));
    for (let n = 1; n <= slide.reveals; n++) if (!steps.has(n)) fail(slide.items[0]?.line ?? 1, `Reveal steps must be contiguous from 1 (missing ${n})`);
  }
  const byId = new Map(slides.map(slide => [slide.id, slide]));
  const ordered: Slide[] = [];
  const visited = new Set<string>();
  function visit(slide: Slide, ancestry: Set<string>, number: string) {
    if (ancestry.has(slide.id)) { fail(slide.items[0]?.line ?? 1, `Cycle at ${slide.id}`); return; }
    if (visited.has(slide.id)) return;
    visited.add(slide.id);
    slide.number = number;
    slide.index = ordered.length;
    ordered.push(slide);
    const next = new Set([...ancestry, slide.id]);
    let child = 0;
    for (const candidate of slides) if (candidate.parent === slide.id) visit(candidate, next, `${number}.${++child}`);
  }
  let root = 0;
  for (const slide of slides) if (!slide.parent) visit(slide, new Set(), String(++root));
  for (const slide of slides) if (!visited.has(slide.id)) {
    let ancestor: Slide | undefined = slide;
    const chain = new Set<string>();
    while (ancestor && !chain.has(ancestor.id)) {
      chain.add(ancestor.id);
      ancestor = ancestor.parent ? byId.get(ancestor.parent) : undefined;
    }
    fail(slide.items[0]?.line ?? 1, `Cycle involving ${slide.id}`);
  }
  return {
    deck: diagnostics.length ? null : {
      title: typeof options.title === 'string' && options.title.trim() && options.title !== 'Untitled presentation'
        ? options.title : filenameTitle || slides[0]?.title || 'Untitled deck',
      ...(hasDocMeta ? { docMeta: parsedDocMeta } : {}),
      master: { ...effectiveMaster, theme }, slides: ordered
    },
    diagnostics
  };
}

export function playableDeck(deck: Deck): Deck {
  if (!deck.slides.some(slide => slide.hidden)) return deck;
  const byId = new Map(deck.slides.map(slide => [slide.id, slide]));
  const visible = deck.slides.filter(slide => !slide.hidden).map(slide => {
    let ancestor = slide.parent ? byId.get(slide.parent) : undefined;
    while (ancestor?.hidden) {
      ancestor = ancestor.parent ? byId.get(ancestor.parent) : undefined;
    }
    return { ...slide, parent: ancestor?.id ?? null };
  });
  const ordered: Slide[] = [];
  function visit(slide: Slide, number: string): void {
    ordered.push({ ...slide, number, index: ordered.length });
    let child = 0;
    for (const candidate of visible) {
      if (candidate.parent === slide.id) visit(candidate, `${number}.${++child}`);
    }
  }
  let root = 0;
  for (const slide of visible) {
    if (!slide.parent) visit(slide, String(++root));
  }
  return { ...deck, slides: ordered };
}

export function audienceProjection(deck: Deck, slideId: string, step: number) {
  const slide = deck.slides.find(item => item.id === slideId);
  if (!slide) throw new Error('Slide not found');
  const projectSlide = (target: Slide, maxStep: number) => ({
    id: target.id, title: target.title, number: target.number, index: target.index,
    layout: target.layout, section: target.section, reveals: target.reveals, metadata: target.metadata,
    ...(target.hideTitle ? { hideTitle: true } : {}),
    ...(target.theme ? { theme: target.theme } : {}),
    ...(target.background ? { background: target.background } : {}),
    ...(target.backgroundImage ? { backgroundImage: target.backgroundImage } : {}),
    ...(target.backgroundScrim !== undefined ? { backgroundScrim: target.backgroundScrim } : {}),
    ...(target.transition ? { transition: target.transition } : {}),
    ...(target.duration !== undefined ? { duration: target.duration } : {}),
    ...(target.dir ? { dir: target.dir } : {}),
    ...(target.lineHeight !== undefined ? { lineHeight: target.lineHeight } : {}),
    ...(target.paragraphGap !== undefined ? { paragraphGap: target.paragraphGap } : {}),
    ...(target.letterSpacing !== undefined ? { letterSpacing: target.letterSpacing } : {}),
    ...(target.eyebrow ? { eyebrow: target.eyebrow } : {}),
    ...(target.subtitle ? { subtitle: target.subtitle } : {}),
    ...(target.accentBar ? { accentBar: target.accentBar } : {}),
    ...(target.revealEffects ? { revealEffects: target.revealEffects } : {}),
    items: target.items.filter(item => item.step <= maxStep).map(({ text, step: itemStep, slot }) => ({ text, step: itemStep, slot })),
  });
  const visibleItems = slide.items.filter(item => item.step <= step);
  const zoomTargetIds = new Set<string>();
  for (const item of visibleItems) {
    for (const dir of extractZoomDirectives(item.text)) {
      const resolved = resolveZoomTargetSlide(deck.slides, dir.kind, dir.target);
      if (resolved && resolved.id !== slide.id && !resolved.hidden) zoomTargetIds.add(resolved.id);
    }
  }
  const zoomSlides = [...zoomTargetIds]
    .map(id => deck.slides.find(s => s.id === id))
    .filter((s): s is Slide => Boolean(s))
    .map(s => projectSlide(s, s.reveals));
  return {
    title: deck.title,
    master: deck.master,
    slide: projectSlide(slide, step),
    ...(zoomSlides.length ? { zoomSlides } : {}),
    total: deck.slides.length, step
  };
}

export function referencedAssets(deck: Deck): string[] {
  const found = new Set<string>();
  const addBgRef = (raw: unknown): void => {
    if (typeof raw !== 'string' || raw === 'none' || raw === sampleImageReference) return;
    const rel = parseAssetReference(raw);
    if (rel) found.add(rel);
  };
  addBgRef(deck.master.backgroundImage);
  for (const fontKey of fontFiles) {
    const rawFont = deck.master[fontKey];
    if (typeof rawFont === 'string') {
      const relFont = parseFontAssetReference(rawFont);
      if (relFont) found.add(relFont);
    }
  }
  const imagePattern = /!\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
  for (const slide of deck.slides) {
    addBgRef(slide.backgroundImage);
    let fence: string | undefined;
    let fenceLang = '';
    let fenceLines: string[] = [];
    for (const item of slide.items) {
      const trimmed = item.text.trim();
      const fenceMatch = /^(`{3,}|~{3,})(.*)$/.exec(trimmed);
      if (fenceMatch) {
        if (!fence) {
          fence = fenceMatch[1];
          fenceLang = /^[^\s{]*/.exec(fenceMatch[2].trim())?.[0].toLowerCase() ?? '';
          fenceLines = [];
        } else if (trimmed.startsWith(fence[0].repeat(fence.length))) {
          if (fenceLang === 'chart') {
            const linkedRel = parseChartLinkedAsset(fenceLines.join('\n'));
            if (linkedRel) found.add(linkedRel);
          }
          fence = undefined;
          fenceLang = '';
          fenceLines = [];
        }
        continue;
      }
      if (fence) {
        if (fenceLang === 'chart') fenceLines.push(item.text);
        continue;
      }
      const withoutInlineCode = item.text.replace(/`+[^`]*`+/g, '');
      for (const match of withoutInlineCode.matchAll(imagePattern)) {
        if (match[1] === sampleImageReference) continue;
        const rel = parseAssetReference(match[1]);
        if (rel) found.add(rel);
      }
      for (const audioMatch of withoutInlineCode.matchAll(/<Audio\b[^>]*\bsrc="([^"]+)"/g)) {
        const rel = parseAudioAssetReference(audioMatch[1]);
        if (rel) found.add(rel);
      }
      for (const videoMatch of withoutInlineCode.matchAll(/<Video\b([^>]*)\/>/g)) {
        const srcAttr = /\bsrc="([^"]+)"/.exec(videoMatch[1])?.[1];
        if (srcAttr) {
          const vRel = parseVideoAssetReference(srcAttr);
          if (vRel) found.add(vRel);
        }
        const posterAttr = /\bposter="([^"]+)"/.exec(videoMatch[1])?.[1];
        if (posterAttr && posterAttr !== sampleImageReference) {
          const pRel = parseAssetReference(posterAttr);
          if (pRel) found.add(pRel);
        }
      }
      for (const sandboxMatch of withoutInlineCode.matchAll(/<Sandbox\b[^>]*\bsrc="([^"]+)"/g)) {
        const sRel = parseIslandAssetReference(sandboxMatch[1]);
        if (sRel) found.add(sRel);
      }
    }
  }
  return [...found];
}
