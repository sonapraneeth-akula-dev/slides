export interface SearchMatch {
  readonly start: number;
  readonly end: number;
  readonly slideId: string | null;
}

export interface SearchOptions {
  readonly caseSensitive?: boolean;
  readonly wholeWord?: boolean;
}

interface SlideSpan {
  readonly id: string;
  readonly start: number;
}

function collectSlideSpans(source: string): SlideSpan[] {
  const spans: SlideSpan[] = [];
  let fence = '';
  let inFrontMatter = source.startsWith('---\n') || source.startsWith('---\r\n');
  let firstLine = true;
  for (const match of source.matchAll(/[^\r\n]*(?:\r?\n|$)/g)) {
    const raw = match[0];
    if (!raw && match.index === source.length) break;
    const trimmed = raw.replace(/\r?\n$/, '').trim();
    if (inFrontMatter) {
      if (firstLine) { firstLine = false; continue; }
      if (trimmed === '---') inFrontMatter = false;
      continue;
    }
    firstLine = false;
    const marker = /^(`{3,}|~{3,})/.exec(trimmed)?.[1];
    if (marker) {
      if (!fence) fence = marker;
      else if (marker[0] === fence[0] && marker.length >= fence.length) fence = '';
      continue;
    }
    if (fence || !trimmed.startsWith('::slide{')) continue;
    const idMatch = /(?:^|\{|\s)id="([A-Za-z][\w-]*)"(?:\s|\}|$)/.exec(trimmed);
    if (idMatch) {
      spans.push({ id: idMatch[1], start: match.index ?? 0 });
    }
  }
  return spans;
}

export function findSlideAtOffset(source: string, offset: number): string | null {
  const spans = collectSlideSpans(source);
  let current: string | null = null;
  for (const span of spans) {
    if (span.start <= offset) current = span.id;
    else break;
  }
  return current;
}

function isWordChar(ch: string | undefined): boolean {
  return Boolean(ch && /[\w]/.test(ch));
}

export function findSourceMatches(source: string, query: string, options: SearchOptions = {}): SearchMatch[] {
  if (!query) return [];
  const spans = collectSlideSpans(source);
  const haystack = options.caseSensitive ? source : source.toLowerCase();
  const needle = options.caseSensitive ? query : query.toLowerCase();
  const matches: SearchMatch[] = [];
  let spanIdx = 0;
  let pos = 0;
  while (pos <= haystack.length - needle.length) {
    const found = haystack.indexOf(needle, pos);
    if (found < 0) break;
    const end = found + needle.length;
    const boundaryOk = !options.wholeWord || (
      (!isWordChar(needle[0]) || !isWordChar(source[found - 1])) &&
      (!isWordChar(needle[needle.length - 1]) || !isWordChar(source[end]))
    );
    if (boundaryOk) {
      while (spanIdx + 1 < spans.length && spans[spanIdx + 1].start <= found) {
        spanIdx++;
      }
      const slideId = spans.length > 0 && spans[spanIdx].start <= found ? spans[spanIdx].id : null;
      matches.push({ start: found, end, slideId });
      pos = end;
    } else {
      pos = found + 1;
    }
  }
  return matches;
}

export function replaceMatchAt(
  source: string,
  match: Pick<SearchMatch, 'start' | 'end'>,
  replacement: string,
): { readonly text: string; readonly nextCursor: number } {
  const start = Math.max(0, Math.min(match.start, source.length));
  const end = Math.max(start, Math.min(match.end, source.length));
  const text = `${source.slice(0, start)}${replacement}${source.slice(end)}`;
  return { text, nextCursor: start + replacement.length };
}

export function replaceAllMatches(
  source: string,
  query: string,
  replacement: string,
  options: SearchOptions = {},
): { readonly text: string; readonly count: number } {
  const matches = findSourceMatches(source, query, options);
  if (!matches.length) return { text: source, count: 0 };
  let out = '';
  let cursor = 0;
  for (const match of matches) {
    out += source.slice(cursor, match.start) + replacement;
    cursor = match.end;
  }
  out += source.slice(cursor);
  return { text: out, count: matches.length };
}
