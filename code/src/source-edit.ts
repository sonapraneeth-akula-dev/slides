import YAML from 'yaml';
import { aspectRatios, backgroundStyles, layouts, metadataPositions, metadataValues, parseTypographySpacing, textDirections, themeNames, transitionPresets, typographySpacingSpecs, type AspectRatio, type BackgroundStyle, type MetadataKey, type TextDirection, type TransitionPreset, type TypographySpacingKey } from './slide-options';
import { parseSlideDuration } from './kiosk';
import { parseAssetReference, parseFontAssetReference, sampleImageReference } from './sample-image-reference';

export type MasterValue = string | number | boolean;

const themes = themeNames;
export { themeNames, layouts };

function frontMatter(source: string): { start: number; end: number; value: string } {
  const normalized = source.replace(/\r\n/g, '\n');
  const match = /^---\n([\s\S]*?)\n---(?:\n|$)/.exec(normalized);
  if (!match) {
    return { start: 0, end: 0, value: 'slides:\n  formatVersion: 1' };
  }
  return { start: 4, end: 4 + match[1].length, value: match[1] };
}

function splitInline(value: string): string[] {
  const pieces: string[] = [];
  let quoted = '';
  let escaped = false;
  let depth = 0;
  let start = 0;
  for (let i = 0; i < value.length; i++) {
    const char = value[i];
    if (escaped) escaped = false;
    else if (char === '\\' && quoted === '"') escaped = true;
    else if (quoted) { if (char === quoted) quoted = ''; }
    else if (char === '"' || char === "'") quoted = char;
    else if (char === '{' || char === '[') depth++;
    else if (char === '}' || char === ']') depth--;
    else if (char === ',' && depth === 0) {
      pieces.push(value.slice(start, i).trim());
      start = i + 1;
    }
  }
  pieces.push(value.slice(start).trim());
  return pieces.filter(Boolean);
}

function changeMapping(source: string, mapping: 'master' | 'layouts', key: string, value?: MasterValue): string {
  const newline = source.includes('\r\n') ? '\r\n' : '\n';
  const normalized = source.replace(/\r\n/g, '\n');
  const front = frontMatter(source);
  const lines = front.value.split('\n');
  let index = lines.findIndex(line => new RegExp(`^  ${mapping}:`).test(line));
  const formatted = typeof value === 'string' ? JSON.stringify(value) : String(value);
  if (index < 0) {
    if (value === undefined) return source;
    const slides = lines.findIndex(line => /^slides:\s*$/.test(line));
    if (slides < 0) throw new Error('Cannot change settings: expected a slides: front matter section.');
    lines.splice(slides + 1, 0, `  ${mapping}: { ${key}: ${formatted} }`);
  } else {
    const inline = /^  [\w-]+:\s*\{(.*)\}\s*$/.exec(lines[index]);
    if (inline) {
      const entries = splitInline(inline[1]).filter(entry => entry.split(':', 1)[0].trim() !== key);
      if (value !== undefined) entries.push(`${key}: ${formatted}`);
      lines[index] = `  ${mapping}: { ${entries.join(', ')} }`;
    } else if (/^  [\w-]+:\s*$/.test(lines[index])) {
      let end = index + 1;
      while (end < lines.length && (lines[end].startsWith('    ') || !lines[end].trim())) end++;
      const existing = lines.slice(index + 1, end);
      const position = existing.findIndex(line => new RegExp(`^    ${key}:`).test(line));
      if (position >= 0) existing.splice(position, 1);
      if (value !== undefined) existing.push(`    ${key}: ${formatted}`);
      if (!existing.some(line => line.trim())) lines[index] = `  ${mapping}: {}`;
      lines.splice(index + 1, end - index - 1, ...existing);
    } else {
      throw new Error(`Cannot change ${mapping}: unsupported front matter shape.`);
    }
  }
  const body = normalized.slice(front.end);
  const result = front.end === 0
    ? `---\n${lines.join('\n').trimEnd()}\n---\n\n${normalized}`
    : `${normalized.slice(0, front.start)}${lines.join('\n')}${body}`;
  return result.replace(/\n/g, newline);
}

function changeMetadata(source: string, key: string, value?: MasterValue): string {
  const newline = source.includes('\r\n') ? '\r\n' : '\n';
  const normalized = source.replace(/\r\n/g, '\n');
  const front = frontMatter(source);
  const lines = front.value.split('\n');
  const master = lines.findIndex(line => /^  master:/.test(line));
  const formatted = typeof value === 'string' ? JSON.stringify(value) : String(value);
  if (master < 0) {
    if (value === undefined) return source;
    const slides = lines.findIndex(line => /^slides:\s*$/.test(line));
    if (slides < 0) throw new Error('Cannot change settings: expected a slides: front matter section.');
    lines.splice(slides + 1, 0, `  master:\n    metadata:\n      ${key}: ${formatted}`);
  } else {
    const inlineMaster = /^  master:\s*\{(.*)\}\s*$/.exec(lines[master]);
    if (inlineMaster) {
      const entries = splitInline(inlineMaster[1]);
      const index = entries.findIndex(entry => /^metadata\s*:/.test(entry));
      if (index < 0) {
        if (value === undefined) return source;
        entries.push(`metadata: { ${key}: ${formatted} }`);
      } else {
        const nested = /^metadata:\s*\{(.*)\}\s*$/.exec(entries[index]);
        if (!nested) throw new Error('Cannot change metadata: expected a mapping.');
        const fields = splitInline(nested[1]).filter(entry => entry.split(':', 1)[0].trim() !== key);
        if (value !== undefined) fields.push(`${key}: ${formatted}`);
        if (fields.length) entries[index] = `metadata: { ${fields.join(', ')} }`;
        else entries.splice(index, 1);
      }
      lines[master] = `  master: { ${entries.join(', ')} }`;
    } else if (/^  master:\s*$/.test(lines[master])) {
      let end = master + 1;
      while (end < lines.length && (lines[end].startsWith('    ') || !lines[end].trim())) end++;
      const index = lines.findIndex((line, position) => position > master && position < end && /^    metadata:/.test(line));
      if (index < 0) {
        if (value === undefined) return source;
        lines.splice(end, 0, `    metadata:\n      ${key}: ${formatted}`);
      } else {
        const inline = /^    metadata:\s*\{(.*)\}\s*$/.exec(lines[index]);
        if (inline) {
          const fields = splitInline(inline[1]).filter(entry => entry.split(':', 1)[0].trim() !== key);
          if (value !== undefined) fields.push(`${key}: ${formatted}`);
          if (fields.length) lines[index] = `    metadata: { ${fields.join(', ')} }`;
          else lines.splice(index, 1);
        } else if (/^    metadata:\s*$/.test(lines[index])) {
          let nestedEnd = index + 1;
          while (nestedEnd < end && (lines[nestedEnd].startsWith('      ') || !lines[nestedEnd].trim())) nestedEnd++;
          const fields = lines.slice(index + 1, nestedEnd);
          const position = fields.findIndex(line => new RegExp(`^      ${key}:`).test(line));
          if (position >= 0) fields.splice(position, 1);
          if (value !== undefined) fields.push(`      ${key}: ${formatted}`);
          if (!fields.some(line => line.trim())) lines.splice(index, nestedEnd - index);
          else lines.splice(index + 1, nestedEnd - index - 1, ...fields);
        } else throw new Error('Cannot change metadata: expected a mapping.');
      }
    } else if (/^  master:\s*\{\s*\}\s*$/.test(lines[master])) {
      if (value === undefined) return source;
      lines[master] = `  master:\n    metadata:\n      ${key}: ${formatted}`;
    } else throw new Error('Cannot change master: unsupported front matter shape.');
  }
  const result = front.end === 0
    ? `---\n${lines.join('\n').trimEnd()}\n---\n\n${normalized}`
    : `${normalized.slice(0, front.start)}${lines.join('\n')}${normalized.slice(front.end)}`;
  return result.replace(/\n/g, newline);
}

export function setTheme(source: string, theme: string): string {
  if (!themes.includes(theme as typeof themes[number])) throw new Error(`Unknown theme: ${theme}`);
  return changeMapping(source, 'master', 'theme', theme);
}

export function clearTheme(source: string): string {
  return changeMapping(source, 'master', 'theme');
}

export function setMaster(source: string, field: string, value?: MasterValue): string {
  if (!/^(surface|text|accent|muted|aspectRatio|transition|duration|loop|dir|lineHeight|paragraphGap|letterSpacing|headingFont|headingFontFile|headingPlacement|bodyFont|bodyFontFile|codeFont|codeFontFile|headingSize|bodySize|codeSize|background|backgroundImage|backgroundScrim|backdrop|logo|footer|footerNumber|(margin|padding)(Top|Right|Bottom|Left)|metadata(Top|Bottom)(Left|Center|Right))$/.test(field)) {
    throw new Error(`Unknown master field: ${field}`);
  }
  if (field === 'dir' && value !== undefined && !textDirections.includes(String(value) as TextDirection)) {
    throw new Error(`Unknown dir: ${value}`);
  }
  if (field === 'duration' && value !== undefined && (typeof value !== 'number' || parseSlideDuration(value) === null)) {
    throw new Error('duration must be between 0 and 3600 seconds.');
  }
  if (field === 'loop' && value !== undefined && typeof value !== 'boolean') {
    throw new Error('loop must be boolean.');
  }
  if (Object.hasOwn(typographySpacingSpecs, field) && value !== undefined) {
    const key = field as TypographySpacingKey;
    if (typeof value !== 'number' || parseTypographySpacing(key, value) === null) {
      const spec = typographySpacingSpecs[key];
      throw new Error(`${field} must be between ${spec.min} and ${spec.max}.`);
    }
  }
  if ((field === 'headingFontFile' || field === 'bodyFontFile' || field === 'codeFontFile') && value !== undefined) {
    if (typeof value !== 'string' || !parseFontAssetReference(value)) {
      throw new Error(`${field} must be a relative assets/<path>.woff2, .woff, or .ttf font file.`);
    }
  }
  if (field === 'aspectRatio' && value !== undefined && !aspectRatios.includes(String(value) as AspectRatio)) {
    throw new Error(`Unknown aspectRatio: ${value}`);
  }
  if (field === 'transition' && value !== undefined && !transitionPresets.includes(String(value) as TransitionPreset)) {
    throw new Error(`Unknown transition: ${value}`);
  }
  if (field === 'background' && value !== undefined && !backgroundStyles.includes(String(value) as BackgroundStyle)) {
    throw new Error(`Unknown background: ${value}`);
  }
  if (field === 'backgroundImage' && value !== undefined) {
    if (typeof value !== 'string' || (value !== sampleImageReference && !parseAssetReference(value))) {
      throw new Error('backgroundImage must be a relative assets/<path> image.');
    }
  }
  if (field === 'backgroundScrim' && value !== undefined) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 0.9) {
      throw new Error('backgroundScrim must be between 0 and 0.9.');
    }
  }
  if (field.startsWith('metadata')) {
    const updated = changeMetadata(source, field, value);
    return changeMapping(updated, 'master', field);
  }
  return changeMapping(source, 'master', field, value);
}

export type DocumentMetaField = 'author' | 'date' | 'description' | 'tags';

export function setDocumentMeta(source: string, field: DocumentMetaField, value?: string | readonly string[]): string {
  const newline = source.includes('\r\n') ? '\r\n' : '\n';
  const normalized = source.replace(/\r\n/g, '\n');
  const front = frontMatter(source);
  const lines = front.value.split('\n');
  const slidesIndex = lines.findIndex(line => /^slides:\s*$/.test(line));
  if (slidesIndex < 0) throw new Error('Cannot change metadata: expected a slides: front matter section.');
  let serialized: string | undefined;
  if (field === 'tags') {
    const rawTags = Array.isArray(value)
      ? value
      : typeof value === 'string'
        ? value.split(',')
        : [];
    const cleaned = rawTags.map(tag => String(tag).trim()).filter(Boolean);
    if (cleaned.length > 12 || cleaned.some(tag => tag.length > 40 || /[\r\n]/.test(tag))) {
      throw new Error('Enter up to 12 tags of 1–40 characters each.');
    }
    serialized = cleaned.length ? `[${cleaned.map(tag => JSON.stringify(tag)).join(', ')}]` : undefined;
  } else if (typeof value === 'string' && value.trim()) {
    const trimmed = value.trim();
    const limit = field === 'description' ? 300 : field === 'date' ? 40 : 120;
    if (trimmed.length > limit || /[\r\n]/.test(trimmed)) {
      throw new Error(`${field} must be single-line text up to ${limit} characters.`);
    }
    serialized = JSON.stringify(trimmed);
  }
  const pattern = new RegExp(`^  ${field}:`);
  const existing = lines.findIndex(line => pattern.test(line));
  if (existing >= 0) {
    let end = existing + 1;
    while (end < lines.length && lines[end].startsWith('    - ')) end++;
    if (serialized === undefined) lines.splice(existing, end - existing);
    else lines.splice(existing, end - existing, `  ${field}: ${serialized}`);
  } else if (serialized !== undefined) {
    const titleIdx = lines.findIndex(line => /^  title:/.test(line));
    lines.splice((titleIdx >= 0 ? titleIdx : slidesIndex) + 1, 0, `  ${field}: ${serialized}`);
  } else {
    return source;
  }
  const result = front.end === 0
    ? `---\n${lines.join('\n')}\n---\n\n${normalized}`
    : `${normalized.slice(0, front.start)}${lines.join('\n')}${normalized.slice(front.end)}`;
  return result.replace(/\n/g, newline);
}

export function setDeckTitle(source: string, title: string): string {
  if (!title.trim() || title.length > 120 || /[\r\n]/.test(title)) throw new Error('Enter a title of 1–120 characters on one line.');
  const newline = source.includes('\r\n') ? '\r\n' : '\n';
  const normalized = source.replace(/\r\n/g, '\n');
  const front = frontMatter(source);
  const lines = front.value.split('\n');
  const slides = lines.findIndex(line => /^slides:\s*$/.test(line));
  if (slides < 0) throw new Error('Cannot change title: expected a slides: front matter section.');
  const index = lines.findIndex(line => /^  title:/.test(line));
  if (index >= 0) lines[index] = `  title: ${JSON.stringify(title.trim())}`;
  else lines.splice(slides + 1, 0, `  title: ${JSON.stringify(title.trim())}`);
  const result = front.end === 0
    ? `---\n${lines.join('\n')}\n---\n\n${normalized}`
    : `${normalized.slice(0, front.start)}${lines.join('\n')}${normalized.slice(front.end)}`;
  return result.replace(/\n/g, newline);
}
export function setLayout(source: string, slideId: string, layout: string): string {
  if (!layouts.includes(layout as typeof layouts[number])) throw new Error(`Unknown layout: ${layout}`);
  return changeSlideAttribute(source, slideId, 'layout', layout);
}

function changeSlideAttribute(source: string, slideId: string, field: string, value?: string): string {
  if (!/^[\w.-]+$/.test(slideId)) throw new Error('Invalid slide ID.');
  const slides = sourceSlides(source);
  if (!slides) throw new Error('Fix slide directives before editing slide settings.');
  const slide = slides.find(item => item.id.value === slideId);
  if (!slide) throw new Error(`Slide ${slideId} was not found in source.`);
  const start = source.indexOf('::slide{', slide.start);
  const prefix = slide.directive.slice(0, -1).replace(new RegExp(`\\s+${field}="[^"]*"`), '');
  const updated = `${prefix}${value === undefined ? '' : ` ${field}="${value}"`}}`;
  return `${source.slice(0, start)}${updated}${source.slice(start + slide.directive.length)}`;
}

export function setSlideSection(source: string, slideId: string, section?: string): string {
  if (section !== undefined && (!section.trim() || section.length > 60 || /["{}<>\r\n]/.test(section))) {
    throw new Error('Section must be 1–60 characters without markup or quotation marks.');
  }
  return changeSlideAttribute(source, slideId, 'section', section?.trim());
}

export function setSlideHideTitle(source: string, slideId: string, hideTitle: boolean): string {
  return changeSlideAttribute(source, slideId, 'hideTitle', hideTitle ? 'true' : undefined);
}

export function setSlideHidden(source: string, slideId: string, hidden: boolean): string {
  return changeSlideAttribute(source, slideId, 'hidden', hidden ? 'true' : undefined);
}

export function setSlideTheme(source: string, slideId: string, theme?: string): string {
  if (theme !== undefined && !themes.includes(theme as typeof themes[number])) throw new Error(`Unknown theme: ${theme}`);
  return changeSlideAttribute(source, slideId, 'theme', theme);
}

export function setSlideBackground(source: string, slideId: string, background?: string): string {
  if (background !== undefined && !backgroundStyles.includes(background as BackgroundStyle)) {
    throw new Error(`Unknown slide background: ${background}`);
  }
  return changeSlideAttribute(source, slideId, 'background', background);
}

export function setSlideBackgroundImage(source: string, slideId: string, backgroundImage?: string): string {
  if (backgroundImage !== undefined && backgroundImage !== 'none' &&
      backgroundImage !== sampleImageReference && !parseAssetReference(backgroundImage)) {
    throw new Error('Slide backgroundImage must be assets/<path> or "none".');
  }
  return changeSlideAttribute(source, slideId, 'backgroundImage', backgroundImage);
}

export function setSlideTransition(source: string, slideId: string, transition?: string): string {
  if (transition !== undefined && !transitionPresets.includes(transition as TransitionPreset)) {
    throw new Error(`Unknown slide transition: ${transition}`);
  }
  return changeSlideAttribute(source, slideId, 'transition', transition);
}

export function setSlideDuration(source: string, slideId: string, duration?: number): string {
  if (duration !== undefined) {
    const parsed = parseSlideDuration(duration);
    if (parsed === null) throw new Error('Slide duration must be between 0 and 3600 seconds.');
    return changeSlideAttribute(source, slideId, 'duration', String(parsed));
  }
  return changeSlideAttribute(source, slideId, 'duration', undefined);
}

export function setSlideDir(source: string, slideId: string, dir?: string): string {
  if (dir !== undefined && !textDirections.includes(dir as TextDirection)) {
    throw new Error(`Unknown slide dir: ${dir}`);
  }
  return changeSlideAttribute(source, slideId, 'dir', dir);
}

export function setSlideSpacing(source: string, slideId: string, field: TypographySpacingKey, value?: number): string {
  if (!Object.hasOwn(typographySpacingSpecs, field)) {
    throw new Error(`Unknown typography spacing field: ${field}`);
  }
  if (value !== undefined) {
    const parsed = parseTypographySpacing(field, value);
    if (parsed === null) {
      const spec = typographySpacingSpecs[field];
      throw new Error(`Slide ${field} must be between ${spec.min} and ${spec.max}.`);
    }
    return changeSlideAttribute(source, slideId, field, String(parsed));
  }
  return changeSlideAttribute(source, slideId, field, undefined);
}

export function setSlideMetadata(source: string, slideId: string, key: MetadataKey, value?: string): string {
  if (!metadataPositions.some(position => `metadata${position}` === key)) throw new Error(`Unknown metadata position: ${key}`);
  if (value !== undefined && !metadataValues.includes(value as typeof metadataValues[number])) {
    throw new Error(`Invalid metadata for ${key}: ${value}`);
  }
  return changeSlideAttribute(source, slideId, key, value);
}

export function insertSlide(source: string, parent?: string, after?: string): { text: string; id: string; start: number } {
  if (parent && !/^[\w.-]+$/.test(parent)) throw new Error('Invalid parent slide ID.');
  if (after && !/^[\w.-]+$/.test(after)) throw new Error('Invalid selected slide ID.');
  let id = `slide-${crypto.randomUUID().slice(0, 8)}`;
  const newline = source.includes('\r\n') ? '\r\n' : '\n';
  let content = `::slide{id="${id}"${parent ? ` parent="${parent}"` : ''}}${newline}${newline}## New slide${newline}${newline}`;
  if (!parent && !after) {
    const prefix = `${source.trimEnd()}${newline}${newline}`;
    return { text: prefix + content, id, start: prefix.length };
  }
  const slides = sourceSlides(source);
  if (!slides || new Set(slides.map(slide => slide.id.value)).size !== slides.length) {
    throw new Error('Fix slide directives before adding a slide.');
  }
  while (slides.some(slide => slide.id.value === id)) id = `slide-${crypto.randomUUID().slice(0, 8)}`;
  content = `::slide{id="${id}"${parent ? ` parent="${parent}"` : ''}}${newline}${newline}## New slide${newline}${newline}`;
  const anchor = parent || after!;
  const byId = new Map(slides.map(slide => [slide.id.value, slide]));
  if (!byId.has(anchor)) throw new Error(`Slide ${anchor} was not found in source.`);
  const children = new Map<string, SlideIds[]>();
  const roots: SlideIds[] = [];
  for (const slide of slides) {
    const ancestor = slide.parent?.value;
    if (!ancestor) roots.push(slide);
    else {
      if (!byId.has(ancestor)) throw new Error(`Unknown parent slide: ${ancestor}`);
      const siblings = children.get(ancestor) || [];
      siblings.push(slide);
      children.set(ancestor, siblings);
    }
  }
  const ordered: SlideIds[] = [];
  const seen = new Set<string>();
  function visit(slide: SlideIds): void {
    if (seen.has(slide.id.value)) throw new Error('Fix slide hierarchy before adding a slide.');
    seen.add(slide.id.value);
    ordered.push(slide);
    for (const child of children.get(slide.id.value) || []) visit(child);
  }
  for (const root of roots) visit(root);
  if (ordered.length !== slides.length) throw new Error('Fix slide hierarchy before adding a slide.');
  const alreadyOrdered = ordered.every((slide, index) => slide === slides[index]);
  const blocks = alreadyOrdered ? null : new Map(slides.map((slide, index) =>
    [slide, source.slice(slide.start, slides[index + 1]?.start ?? source.length)]));
  const arranged = blocks ? source.slice(0, slides[0].start) + ordered.map(slide => blocks.get(slide)!).join('') : source;
  const arrangedSlides = arranged === source ? slides : sourceSlides(arranged)!;
  const arrangedById = new Map(arrangedSlides.map(slide => [slide.id.value, slide]));
  let target = anchor;
  if (!parent) {
    const visited = new Set<string>();
    while (arrangedById.get(target)?.parent?.value) {
      if (visited.has(target)) throw new Error('Fix slide hierarchy before adding a slide.');
      visited.add(target);
      target = arrangedById.get(target)!.parent!.value;
    }
  }
  const index = arrangedSlides.findIndex(slide => slide.id.value === target);
  const next = arrangedSlides.slice(index + 1).find(slide => {
    let ancestor = slide.parent?.value;
    const seen = new Set<string>();
    while (ancestor && !seen.has(ancestor)) {
      if (ancestor === target) return false;
      seen.add(ancestor);
      ancestor = arrangedById.get(ancestor)?.parent?.value;
    }
    return true;
  });
  if (!next) {
    const prefix = `${arranged.trimEnd()}${newline}${newline}`;
    return { text: prefix + content, id, start: prefix.length };
  }
  const before = arranged.slice(0, next.start);
  const separator = before.endsWith(newline + newline) ? '' : before.endsWith(newline) ? newline : newline + newline;
  return { text: `${before}${separator}${content}${arranged.slice(next.start)}`, id, start: before.length + separator.length };
}

export function addSlide(source: string, parent?: string, after?: string): string {
  return insertSlide(source, parent, after).text;
}

export interface SampleSlideInput {
  readonly layout: string;
  readonly body: string;
  readonly slots?: Readonly<Record<string, string>>;
}

export function insertSampleSlide(source: string, sample: SampleSlideInput, after?: string): { text: string; id: string; start: number } {
  if (!layouts.includes(sample.layout as typeof layouts[number])) {
    throw new Error(`Unknown sample layout: ${sample.layout}`);
  }
  const inserted = insertSlide(source, undefined, after);
  const newline: '\n' | '\r\n' = source.includes('\r\n') ? '\r\n' : '\n';
  const layoutAttr = sample.layout === 'title-content' ? '' : ` layout="${sample.layout}"`;
  const parts: string[] = [`::slide{id="${inserted.id}"${layoutAttr}}`];
  if (sample.body.trim()) {
    parts.push('', sample.body.replace(/\r?\n/g, newline));
  }
  for (const [slotName, slotContent] of Object.entries(sample.slots ?? {})) {
    parts.push('', `:::slot{name="${slotName}"}`, slotContent.replace(/\r?\n/g, newline), ':::');
  }
  const replacement = `${parts.join(newline)}${newline}${newline}`;
  const placeholder = `::slide{id="${inserted.id}"}${newline}${newline}## New slide${newline}${newline}`;
  const text = inserted.text.replace(placeholder, replacement);
  return { text, id: inserted.id, start: inserted.start };
}

interface ParsedSlideGraph {
  readonly newline: '\n' | '\r\n';
  readonly preamble: string;
  readonly byId: Map<string, SlideIds>;
  readonly blocks: Map<string, string>;
  readonly roots: string[];
  readonly children: Map<string, string[]>;
  readonly orderedIds: string[];
}

function parseSlideGraph(source: string): ParsedSlideGraph {
  const slides = sourceSlides(source);
  if (!slides?.length || new Set(slides.map(slide => slide.id.value)).size !== slides.length) {
    throw new Error('Fix slide directives before modifying slides.');
  }
  const newline: '\n' | '\r\n' = source.includes('\r\n') ? '\r\n' : '\n';
  const preamble = source.slice(0, slides[0].start);
  const byId = new Map(slides.map(slide => [slide.id.value, slide]));
  const blocks = new Map(slides.map((slide, index) => [
    slide.id.value,
    source.slice(slide.start, slides[index + 1]?.start ?? source.length),
  ]));
  const roots: string[] = [];
  const children = new Map<string, string[]>();
  for (const slide of slides) {
    const parentId = slide.parent?.value;
    if (!parentId) roots.push(slide.id.value);
    else {
      if (!byId.has(parentId)) throw new Error(`Unknown parent slide: ${parentId}`);
      const list = children.get(parentId) || [];
      list.push(slide.id.value);
      children.set(parentId, list);
    }
  }
  const orderedIds: string[] = [];
  const seen = new Set<string>();
  const visit = (id: string): void => {
    if (seen.has(id)) throw new Error('Fix slide hierarchy before modifying slides.');
    seen.add(id);
    orderedIds.push(id);
    for (const childId of children.get(id) || []) visit(childId);
  };
  for (const rootId of roots) visit(rootId);
  if (orderedIds.length !== slides.length) throw new Error('Fix slide hierarchy before modifying slides.');
  return { newline, preamble, byId, blocks, roots, children, orderedIds };
}

function assembleSlideBlocks(preamble: string, orderedBlocks: readonly string[], newline: '\n' | '\r\n'): string {
  const normalized = orderedBlocks.map((block, index) => {
    if (index === orderedBlocks.length - 1) return block;
    return block.endsWith(newline) ? block : `${block}${newline}${newline}`;
  });
  return preamble + normalized.join('');
}

export function duplicateSlide(source: string, slideId: string): { text: string; id: string; start: number } {
  const graph = parseSlideGraph(source);
  if (!graph.byId.has(slideId)) throw new Error(`Slide ${slideId} was not found in source.`);
  const baseSlug = slideId.replace(/-copy(?:-\d+)?$/, '').slice(0, 48) || 'slide';
  let candidate = `${baseSlug}-copy`;
  for (let suffix = 2; graph.byId.has(candidate); suffix++) {
    candidate = `${baseSlug}-copy-${suffix}`;
  }
  const originalBlock = graph.blocks.get(slideId)!;
  const directiveEnd = originalBlock.indexOf(graph.newline);
  const firstLine = directiveEnd >= 0 ? originalBlock.slice(0, directiveEnd) : originalBlock;
  const rest = directiveEnd >= 0 ? originalBlock.slice(directiveEnd) : '';
  const clonedFirstLine = firstLine.replace(
    new RegExp(`(\\bid=")${slideId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(")`),
    `$1${candidate}$2`,
  );
  const clonedBlock = `${clonedFirstLine}${rest.endsWith(graph.newline) ? rest : `${rest}${graph.newline}`}`;
  const subtree = new Set<string>();
  const collect = (id: string): void => {
    subtree.add(id);
    for (const childId of graph.children.get(id) || []) collect(childId);
  };
  collect(slideId);
  let insertAfterIdx = graph.orderedIds.indexOf(slideId);
  while (insertAfterIdx + 1 < graph.orderedIds.length && subtree.has(graph.orderedIds[insertAfterIdx + 1])) {
    insertAfterIdx++;
  }
  const beforeBlocks = graph.orderedIds.slice(0, insertAfterIdx + 1).map(id => graph.blocks.get(id)!);
  const afterBlocks = graph.orderedIds.slice(insertAfterIdx + 1).map(id => graph.blocks.get(id)!);
  const prefix = assembleSlideBlocks(graph.preamble, [...beforeBlocks, ''], graph.newline);
  const text = assembleSlideBlocks(graph.preamble, [...beforeBlocks, clonedBlock, ...afterBlocks], graph.newline);
  return { text, id: candidate, start: prefix.length };
}

export function deleteSlide(source: string, slideId: string): { text: string; nextSelectedId: string } {
  const graph = parseSlideGraph(source);
  const target = graph.byId.get(slideId);
  if (!target) throw new Error(`Slide ${slideId} was not found in source.`);
  if (graph.orderedIds.length <= 1) throw new Error('A deck must keep at least one slide.');
  const targetIdx = graph.orderedIds.indexOf(slideId);
  const nextSelectedId = graph.orderedIds[targetIdx + 1] ?? graph.orderedIds[targetIdx - 1]!;
  const promotedParent = target.parent?.value;
  const directChildren = new Set(graph.children.get(slideId) || []);
  const remainingBlocks = graph.orderedIds
    .filter(id => id !== slideId)
    .map(id => {
      const rawBlock = graph.blocks.get(id)!;
      if (!directChildren.has(id)) return rawBlock;
      const lineEnd = rawBlock.indexOf(graph.newline);
      const head = lineEnd >= 0 ? rawBlock.slice(0, lineEnd) : rawBlock;
      const body = lineEnd >= 0 ? rawBlock.slice(lineEnd) : '';
      const stripped = head.slice(0, -1).replace(/\s+parent="[^"]*"/, '');
      const updatedHead = `${stripped}${promotedParent ? ` parent="${promotedParent}"` : ''}}`;
      return `${updatedHead}${body}`;
    });
  let assembled = assembleSlideBlocks(graph.preamble, remainingBlocks, graph.newline);
  try { assembled = changeMapping(assembled, 'layouts', slideId, undefined); } catch { /* no layouts mapping */ }
  return { text: assembled, nextSelectedId };
}

export type SlideMoveTarget =
  | 'up'
  | 'down'
  | { readonly beforeSlideId: string }
  | { readonly afterSlideId: string }
  | { readonly overSlideId: string };

export function moveSlide(source: string, slideId: string, target: SlideMoveTarget): string {
  const graph = parseSlideGraph(source);
  const current = graph.byId.get(slideId);
  if (!current) throw new Error(`Slide ${slideId} was not found in source.`);
  const parentId = current.parent?.value;
  const siblings = [...(parentId ? (graph.children.get(parentId) || []) : graph.roots)];
  const fromIdx = siblings.indexOf(slideId);
  if (fromIdx < 0) return source;
  if (target === 'up') {
    if (fromIdx === 0) return source;
    [siblings[fromIdx - 1], siblings[fromIdx]] = [siblings[fromIdx], siblings[fromIdx - 1]];
  } else if (target === 'down') {
    if (fromIdx >= siblings.length - 1) return source;
    [siblings[fromIdx], siblings[fromIdx + 1]] = [siblings[fromIdx + 1], siblings[fromIdx]];
  } else if ('beforeSlideId' in target) {
    if (target.beforeSlideId === slideId) return source;
    const toIdx = siblings.indexOf(target.beforeSlideId);
    if (toIdx < 0) throw new Error('Slides can only be reordered within the same parent level.');
    siblings.splice(fromIdx, 1);
    const insertAt = siblings.indexOf(target.beforeSlideId);
    siblings.splice(insertAt, 0, slideId);
  } else if ('afterSlideId' in target) {
    if (target.afterSlideId === slideId) return source;
    const toIdx = siblings.indexOf(target.afterSlideId);
    if (toIdx < 0) throw new Error('Slides can only be reordered within the same parent level.');
    siblings.splice(fromIdx, 1);
    const insertAt = siblings.indexOf(target.afterSlideId);
    siblings.splice(insertAt + 1, 0, slideId);
  } else {
    if (target.overSlideId === slideId) return source;
    const toIdx = siblings.indexOf(target.overSlideId);
    if (toIdx < 0) throw new Error('Slides can only be reordered within the same parent level.');
    const placeAfter = fromIdx < toIdx;
    siblings.splice(fromIdx, 1);
    const anchorIdx = siblings.indexOf(target.overSlideId);
    siblings.splice(placeAfter ? anchorIdx + 1 : anchorIdx, 0, slideId);
  }
  const updatedChildren = new Map(graph.children);
  const updatedRoots = parentId ? graph.roots : siblings;
  if (parentId) updatedChildren.set(parentId, siblings);
  const reorderedIds: string[] = [];
  const walk = (id: string): void => {
    reorderedIds.push(id);
    for (const childId of updatedChildren.get(id) || []) walk(childId);
  };
  for (const rootId of updatedRoots) walk(rootId);
  return assembleSlideBlocks(graph.preamble, reorderedIds.map(id => graph.blocks.get(id)!), graph.newline);
}

type IdSpan = { value: string; start: number; end: number };
type SlideIds = { id: IdSpan; parent?: IdSpan; directive: string; start: number };
type IdReplacement = { start: number; end: number; value: string };

function sourceSlides(source: string): SlideIds[] | null {
  const result: SlideIds[] = [];
  let fence = '';
  let frontMatter = source.startsWith('---\n') || source.startsWith('---\r\n');
  let firstLine = true;
  for (const match of source.matchAll(/[^\r\n]*(?:\r?\n|$)/g)) {
    const line = match[0].replace(/\r?\n$/, '');
    const trimmed = line.trim();
    if (frontMatter) {
      if (firstLine) { firstLine = false; continue; }
      if (trimmed === '---') frontMatter = false;
      continue;
    }
    firstLine = false;
    const marker = /^(`{3,}|~{3,})/.exec(trimmed)?.[1];
    if (marker) {
      if (!fence) fence = marker;
      else if (marker[0] === fence[0] && marker.length >= fence.length) fence = '';
    }
    if (fence || marker || !trimmed.startsWith('::slide{')) continue;
    const directive = /^::slide\{(.*)\}$/.exec(trimmed);
    if (!directive) return null;
    const attributes = new Map<string, IdSpan>();
    let rest = directive[1];
    let offset = match.index! + line.indexOf('::slide{') + '::slide{'.length;
    while (rest.trim()) {
      const spaces = /^\s*/.exec(rest)![0].length;
      rest = rest.slice(spaces);
      offset += spaces;
      const attribute = /^([a-zA-Z][\w-]*)="([^"]*)"(?:\s+|$)/.exec(rest);
      if (!attribute || attributes.has(attribute[1]) ||
          !['id', 'parent', 'layout', 'section', 'title', 'hideTitle', 'hidden', 'theme', 'background', 'backgroundImage', 'backgroundScrim', 'transition', 'duration', 'dir', 'lineHeight', 'paragraphGap', 'letterSpacing', 'eyebrow', 'subtitle', 'accentBar'].includes(attribute[1]) &&
          !metadataPositions.some(position => attribute[1] === `metadata${position}`)) return null;
      const start = offset + attribute[1].length + 2;
      attributes.set(attribute[1], { value: attribute[2], start, end: start + attribute[2].length });
      offset += attribute[0].length;
      rest = rest.slice(attribute[0].length);
    }
    const id = attributes.get('id');
    if (!id || !/^[A-Za-z][\w-]*$/.test(id.value)) return null;
    result.push({ id, parent: attributes.get('parent'), directive: trimmed, start: match.index! });
  }
  return frontMatter ? null : result;
}

export function hasUniqueSlideIds(source: string): boolean {
  const slides = sourceSlides(source);
  return !!slides?.length && new Set(slides.map(slide => slide.id.value)).size === slides.length;
}

export function findSlideOffset(source: string, slideId: string): number | null {
  if (!/^[A-Za-z][\w-]*$/.test(slideId)) return null;
  const parsed = sourceSlides(source)?.find(slide => slide.id.value === slideId);
  if (parsed) return parsed.start;
  let fence = '';
  let frontMatter = source.startsWith('---\n') || source.startsWith('---\r\n');
  let firstLine = true;
  const idPattern = new RegExp(`(?:^|\\{|\\s)id="${slideId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"(?:\\s|\\}|$)`);
  for (const match of source.matchAll(/[^\r\n]*(?:\r?\n|$)/g)) {
    const line = match[0].replace(/\r?\n$/, '');
    const trimmed = line.trim();
    if (frontMatter) {
      if (firstLine) { firstLine = false; continue; }
      if (trimmed === '---') frontMatter = false;
      continue;
    }
    firstLine = false;
    const marker = /^(`{3,}|~{3,})/.exec(trimmed)?.[1];
    if (marker) {
      if (!fence) fence = marker;
      else if (marker[0] === fence[0] && marker.length >= fence.length) fence = '';
    }
    if (!fence && !marker && trimmed.startsWith('::slide{') && idPattern.test(trimmed)) {
      return match.index! + line.indexOf('::slide{');
    }
  }
  return null;
}

export function propagateSlideIdChange(previous: string, current: string):
  { text: string; oldId: string; newId: string; replacements: IdReplacement[] } | null {
  const oldSlides = sourceSlides(previous);
  const newSlides = sourceSlides(current);
  if (!oldSlides?.length || !newSlides || oldSlides.length !== newSlides.length ||
      new Set(oldSlides.map(slide => slide.id.value)).size !== oldSlides.length ||
      new Set(newSlides.map(slide => slide.id.value)).size !== newSlides.length) return null;
  const renamed = oldSlides.flatMap((slide, index) => slide.id.value === newSlides[index].id.value ? [] : [index]);
  if (renamed.length !== 1) return null;
  const index = renamed[0];
  const oldId = oldSlides[index].id.value;
  const newId = newSlides[index].id.value;
  if (oldSlides[index].directive.replace(`id="${oldId}"`, 'id=""') !==
      newSlides[index].directive.replace(`id="${newId}"`, 'id=""')) return null;
  const replacements: IdReplacement[] = newSlides
    .filter(slide => slide.parent?.value === oldId)
    .map(slide => ({ start: slide.parent!.start, end: slide.parent!.end, value: newId }));

  const front = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(current);
  if (front) {
    const document = YAML.parseDocument(front[1], { uniqueKeys: true });
    if (document.errors.length) throw new Error('Fix YAML frontmatter before renaming a slide ID.');
    const layouts = document.getIn(['slides', 'layouts'], true);
    if (YAML.isMap(layouts)) {
      const key = layouts.items.find(pair => YAML.isScalar(pair.key) && pair.key.value === oldId)?.key;
      if (YAML.isScalar(key) && key.range) {
        if (layouts.items.some(pair => YAML.isScalar(pair.key) && pair.key.value === newId)) {
          throw new Error(`Cannot rename slide ID: slides.layouts already has a key for ${newId}.`);
        }
        const start = front.index! + front[0].indexOf(front[1]) + key.range[0];
        const original = current.slice(start, front.index! + front[0].indexOf(front[1]) + key.range[1]);
        const value = original.startsWith('"') ? JSON.stringify(newId)
          : original.startsWith("'") ? `'${newId}'` : newId;
        replacements.push({ start, end: start + original.length, value });
      }
    }
  }
  let text = current;
  for (const replacement of [...replacements].sort((a, b) => b.start - a.start)) {
    text = text.slice(0, replacement.start) + replacement.value + text.slice(replacement.end);
  }
  return { text, oldId, newId, replacements };
}

export interface EditableLine { start: number; end: number; text: string; display: string }
export type EditableBlockKind = 'paragraph' | 'heading' | 'list-item';
export interface EditableBlock extends EditableLine {
  readonly kind: EditableBlockKind;
  readonly prefix: string;
}

function hasInlineMarkup(raw: string): boolean {
  return /(^|[^\\])(?:\\\\)*[`*_![\]<>$~^]/.test(raw) ||
    /\\(?![\\`*_{}\[\]()#+.!|>~:$^-])/.test(raw);
}

function unescapePlain(raw: string): string {
  return raw.replace(/\\([\\`*_{}\[\]()#+.!|>~:$^-])/g, '$1');
}

function escapePlain(raw: string, hasBlockPrefix = false): string {
  const inlineEscaped = raw.replace(/([\\`*_{}\[\]()!|>~:$^])/g, '\\$1');
  if (hasBlockPrefix) return inlineEscaped;
  return inlineEscaped
    .replace(/^(\s*)([#+-])/, '$1\\$2')
    .replace(/^(\s*\d+)\./, '$1\\.');
}

export function editableBlocks(source: string, slideId: string, body: string): EditableBlock[] {
  if (!/^[\w.-]+$/.test(slideId)) return [];
  const baseline: string[] = [];
  const blocks: EditableBlock[] = [];
  let active = false;
  let found = false;
  let container = false;
  let fence = '';
  for (const match of source.matchAll(/[^\r\n]*(?:\r?\n|$)/g)) {
    const line = match[0].replace(/\r?\n$/, '');
    const trimmed = line.trim();
    const marker = /^(`{3,}|~{3,})/.exec(trimmed)?.[1];
    const inFence = !!fence || !!marker;
    if (marker) {
      if (!fence) fence = marker;
      else if (marker[0] === fence[0] && marker.length >= fence.length) fence = '';
    }
    if (!inFence && /^::slide\{/.test(trimmed)) {
      if (active) break;
      active = /\bid="([^"]+)"/.exec(trimmed)?.[1] === slideId;
      found ||= active;
      continue;
    }
    if (!active) continue;
    if (!inFence && trimmed === ':::') { container = false; continue; }
    if (!inFence && trimmed.startsWith(':::')) { container = true; continue; }
    if (container) continue;
    baseline.push(line);
    if (inFence || !trimmed) continue;
    const headingMatch = /^(\s*#{1,3}\s+)(.+)$/.exec(line);
    if (headingMatch) {
      const content = headingMatch[2];
      if (!hasInlineMarkup(content)) {
        blocks.push({
          kind: 'heading',
          prefix: headingMatch[1],
          text: line,
          start: match.index!,
          end: match.index! + line.length,
          display: unescapePlain(content),
        });
      }
      continue;
    }
    const listMatch = /^(\s*(?:[-*+]|\d+\.)\s+)(.+)$/.exec(line);
    if (listMatch) {
      const content = listMatch[2];
      if (!hasInlineMarkup(content)) {
        blocks.push({
          kind: 'list-item',
          prefix: listMatch[1],
          text: line,
          start: match.index!,
          end: match.index! + line.length,
          display: unescapePlain(content),
        });
      }
      continue;
    }
    if (/^\s*(?:#|>|[-*+]|\d+\.|::|!|\|)/.test(line) || hasInlineMarkup(line)) continue;
    blocks.push({
      kind: 'paragraph',
      prefix: '',
      text: line,
      start: match.index!,
      end: match.index! + line.length,
      display: unescapePlain(line),
    });
  }
  return found && baseline.join('\n').trim() === body.trim() ? blocks : [];
}

export function editableLines(source: string, slideId: string, body: string): EditableLine[] {
  return editableBlocks(source, slideId, body)
    .filter(block => block.kind === 'paragraph')
    .map(({ start, end, text, display }) => ({ start, end, text, display }));
}

export function replaceEditableBlock(source: string, block: EditableBlock, replacement: string): string {
  if (source.slice(block.start, block.end) !== block.text || /[\r\n]/.test(replacement)) {
    throw new Error('Preview edit is stale or contains a newline.');
  }
  if (block.kind !== 'paragraph' && !replacement.trim()) {
    throw new Error('Heading or list item text cannot be empty.');
  }
  const escaped = escapePlain(replacement, block.prefix.length > 0);
  return `${source.slice(0, block.start)}${block.prefix}${escaped}${source.slice(block.end)}`;
}

export function replacePlainLine(source: string, line: EditableLine, replacement: string): string {
  return replaceEditableBlock(source, { ...line, kind: 'paragraph', prefix: '' }, replacement);
}
