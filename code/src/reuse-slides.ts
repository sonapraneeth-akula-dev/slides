import { compileDeck } from './deck';
import { parseAnyDeckAsset, sampleImageReference } from './sample-image-reference';

export interface ImportableSlide {
  readonly id: string;
  readonly title: string;
  readonly layout: string;
  readonly section?: string;
  readonly hidden?: boolean;
  readonly parentId?: string;
  readonly rawBlock: string;
  readonly referencedAssets: readonly string[];
}

export interface ImportableSlideInput {
  readonly id: string;
  readonly parentId?: string;
  readonly rawBlock: string;
}

export interface ImportSlidesResult {
  readonly text: string;
  readonly importedIds: readonly string[];
  readonly idMap: Readonly<Record<string, string>>;
  readonly start: number;
}

interface RawSlideSlice {
  readonly id: string;
  readonly parentId?: string;
  readonly titleAttr?: string;
  readonly layoutAttr?: string;
  readonly sectionAttr?: string;
  readonly hiddenAttr?: boolean;
  readonly start: number;
  readonly rawBlock: string;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function scanRawSlideSlices(source: string): RawSlideSlice[] {
  const slices: Array<Omit<RawSlideSlice, 'rawBlock'>> = [];
  let fence = '';
  let inFrontMatter = source.startsWith('---\n') || source.startsWith('---\r\n');
  let firstLine = true;

  for (const match of source.matchAll(/[^\r\n]*(?:\r?\n|$)/g)) {
    if (match[0].length === 0) break;
    const line = match[0].replace(/\r?\n$/, '');
    const trimmed = line.trim();
    if (inFrontMatter) {
      if (firstLine) {
        firstLine = false;
        continue;
      }
      if (trimmed === '---') inFrontMatter = false;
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
    if (!directive) continue;
    const attrs = new Map<string, string>();
    for (const attrMatch of directive[1].matchAll(/([a-zA-Z][\w-]*)="([^"]*)"/g)) {
      attrs.set(attrMatch[1], attrMatch[2]);
    }
    const id = attrs.get('id');
    if (!id || !/^[A-Za-z][\w-]*$/.test(id)) continue;
    slices.push({
      id,
      parentId: attrs.get('parent'),
      titleAttr: attrs.get('title'),
      layoutAttr: attrs.get('layout'),
      sectionAttr: attrs.get('section'),
      hiddenAttr: attrs.get('hidden') === 'true',
      start: match.index ?? 0,
    });
  }

  return slices.map((slice, idx) => ({
    ...slice,
    rawBlock: source.slice(slice.start, slices[idx + 1]?.start ?? source.length),
  }));
}

function fallbackHeadingTitle(rawBlock: string, id: string): string {
  for (const line of rawBlock.split(/\r?\n/).slice(1)) {
    const match = /^#{1,3}\s+(.+?)\s*$/.exec(line.trim());
    if (match) return match[1].replace(/[*_`~]/g, '').trim() || id;
  }
  return id;
}

export function collectSlideAssetReferences(rawBlock: string): string[] {
  const found = new Set<string>();
  for (const match of rawBlock.matchAll(/assets\/[\w./-]+/g)) {
    const candidate = match[0].replace(/[.,;:!?)]+$/, '');
    if (candidate === sampleImageReference) continue;
    const parsed = parseAnyDeckAsset(candidate);
    if (parsed) found.add(parsed.rel);
  }
  return [...found];
}

export function rewriteSlideBlockAssets(
  rawBlock: string,
  assetMap: Readonly<Record<string, string>>,
): string {
  let updated = rawBlock;
  for (const [oldRel, newRel] of Object.entries(assetMap)) {
    if (!oldRel || !newRel || oldRel === newRel) continue;
    const pattern = new RegExp(`assets/${escapeRegExp(oldRel)}(?![\\w./-])`, 'g');
    updated = updated.replace(pattern, `assets/${newRel}`);
  }
  return updated;
}

export function extractImportableSlides(source: string, fallbackTitle?: string): ImportableSlide[] {
  const rawSlices = scanRawSlideSlices(source);
  if (!rawSlices.length) return [];
  const compiled = compileDeck(source, fallbackTitle).deck;
  const compiledById = new Map((compiled?.slides ?? []).map(slide => [slide.id, slide]));

  return rawSlices.map(slice => {
    const cSlide = compiledById.get(slice.id);
    return {
      id: slice.id,
      title: cSlide?.title || slice.titleAttr || fallbackHeadingTitle(slice.rawBlock, slice.id),
      layout: cSlide?.layout || slice.layoutAttr || 'title-content',
      ...(cSlide?.section || slice.sectionAttr ? { section: cSlide?.section ?? slice.sectionAttr } : {}),
      ...((cSlide?.hidden ?? slice.hiddenAttr) ? { hidden: true } : {}),
      ...(slice.parentId ? { parentId: slice.parentId } : {}),
      rawBlock: slice.rawBlock,
      referencedAssets: collectSlideAssetReferences(slice.rawBlock),
    };
  });
}

function uniqueImportedId(originalId: string, usedIds: Set<string>): string {
  const base = originalId.replace(/-\d+$/, '').slice(0, 48) || 'slide';
  if (!usedIds.has(originalId)) {
    usedIds.add(originalId);
    return originalId;
  }
  for (let suffix = 2; ; suffix++) {
    const candidate = `${base}-${suffix}`;
    if (!usedIds.has(candidate)) {
      usedIds.add(candidate);
      return candidate;
    }
  }
}

export function importSlideBlocksIntoSource(
  targetSource: string,
  slidesToImport: readonly ImportableSlideInput[],
  afterSlideId?: string,
): ImportSlidesResult {
  if (!slidesToImport.length) {
    throw new Error('Select at least one slide to import.');
  }
  const newline: '\n' | '\r\n' = targetSource.includes('\r\n') ? '\r\n' : '\n';
  const targetSlices = scanRawSlideSlices(targetSource);
  const usedIds = new Set(targetSlices.map(slice => slice.id));
  const selectedIds = new Set(slidesToImport.map(slide => slide.id));

  const idMap: Record<string, string> = {};
  for (const slide of slidesToImport) {
    idMap[slide.id] = uniqueImportedId(slide.id, usedIds);
  }

  // Order imported slides so imported parents always precede their imported children.
  const byOriginalId = new Map(slidesToImport.map(slide => [slide.id, slide]));
  const childrenMap = new Map<string, ImportableSlideInput[]>();
  const roots: ImportableSlideInput[] = [];
  for (const slide of slidesToImport) {
    if (slide.parentId && selectedIds.has(slide.parentId) && byOriginalId.has(slide.parentId)) {
      const list = childrenMap.get(slide.parentId) ?? [];
      list.push(slide);
      childrenMap.set(slide.parentId, list);
    } else {
      roots.push(slide);
    }
  }
  const orderedImports: ImportableSlideInput[] = [];
  const visited = new Set<string>();
  const walkImport = (slide: ImportableSlideInput): void => {
    if (visited.has(slide.id)) return;
    visited.add(slide.id);
    orderedImports.push(slide);
    for (const child of childrenMap.get(slide.id) ?? []) walkImport(child);
  };
  for (const root of roots) walkImport(root);
  for (const slide of slidesToImport) walkImport(slide);

  const transformedBlocks = orderedImports.map(slide => {
    const normalized = slide.rawBlock.replace(/\r?\n/g, newline).trimEnd();
    const firstBreak = normalized.indexOf(newline);
    let head = firstBreak >= 0 ? normalized.slice(0, firstBreak) : normalized;
    let body = firstBreak >= 0 ? normalized.slice(firstBreak) : '';

    const mappedId = idMap[slide.id];
    head = head.replace(
      new RegExp(`(\\bid=")${escapeRegExp(slide.id)}(")`),
      `$1${mappedId}$2`,
    );
    if (slide.parentId) {
      if (selectedIds.has(slide.parentId)) {
        const mappedParent = idMap[slide.parentId];
        head = head.replace(
          new RegExp(`(\\bparent=")${escapeRegExp(slide.parentId)}(")`),
          `$1${mappedParent}$2`,
        );
      } else {
        head = head.slice(0, -1).replace(/\s+parent="[^"]*"/, '') + '}';
      }
    }

    for (const [origId, newId] of Object.entries(idMap)) {
      if (origId === newId) continue;
      body = body
        .replace(new RegExp(`(\\]\\(#)${escapeRegExp(origId)}(\\))`, 'g'), `$1${newId}$2`)
        .replace(new RegExp(`(\\bslide=")${escapeRegExp(origId)}(")`, 'g'), `$1${newId}$2`);
    }

    return `${head}${body}${newline}`;
  });

  const importedChunk = transformedBlocks.join(newline);
  const importedIds = orderedImports.map(slide => idMap[slide.id]);

  if (!targetSlices.length || !afterSlideId || !targetSlices.some(slice => slice.id === afterSlideId)) {
    const trimmedTarget = targetSource.trimEnd();
    const prefix = trimmedTarget ? `${trimmedTarget}${newline}${newline}` : '';
    return {
      text: `${prefix}${importedChunk}`,
      importedIds,
      idMap,
      start: prefix.length,
    };
  }

  // Find end of afterSlideId's subtree in targetSlices.
  const subtree = new Set<string>([afterSlideId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const slice of targetSlices) {
      if (slice.parentId && subtree.has(slice.parentId) && !subtree.has(slice.id)) {
        subtree.add(slice.id);
        changed = true;
      }
    }
  }
  let insertAfterIdx = targetSlices.findIndex(slice => slice.id === afterSlideId);
  while (insertAfterIdx + 1 < targetSlices.length && subtree.has(targetSlices[insertAfterIdx + 1].id)) {
    insertAfterIdx++;
  }

  const nextSlice = targetSlices[insertAfterIdx + 1];
  if (!nextSlice) {
    const prefix = `${targetSource.trimEnd()}${newline}${newline}`;
    return {
      text: `${prefix}${importedChunk}`,
      importedIds,
      idMap,
      start: prefix.length,
    };
  }

  const before = targetSource.slice(0, nextSlice.start).trimEnd();
  const after = targetSource.slice(nextSlice.start);
  const prefix = `${before}${newline}${newline}`;
  return {
    text: `${prefix}${importedChunk}${newline}${after}`,
    importedIds,
    idMap,
    start: prefix.length,
  };
}
