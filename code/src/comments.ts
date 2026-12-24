export interface SlideComment {
  readonly author?: string;
  readonly resolved?: boolean;
  readonly text: string;
}

export interface LiveParkingNote {
  readonly id: string;
  readonly slideId: string;
  readonly text: string;
  readonly createdAt: number;
}

function findSlideRangeInSource(source: string, slideId: string): { start: number; end: number; newline: '\n' | '\r\n' } | null {
  const newline: '\n' | '\r\n' = source.includes('\r\n') ? '\r\n' : '\n';
  let fence = '';
  let inFront = source.startsWith('---\n') || source.startsWith('---\r\n');
  let firstLine = true;
  const starts: Array<{ id: string; pos: number }> = [];
  for (const match of source.matchAll(/[^\r\n]*(?:\r?\n|$)/g)) {
    const raw = match[0];
    if (!raw && match.index === source.length) break;
    const trimmed = raw.replace(/\r?\n$/, '').trim();
    if (inFront) {
      if (firstLine) { firstLine = false; continue; }
      if (trimmed === '---') inFront = false;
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
    const id = /(?:^|\{|\s)id="([A-Za-z][\w-]*)"(?:\s|\}|$)/.exec(trimmed)?.[1];
    if (id) starts.push({ id, pos: match.index ?? 0 });
  }
  const idx = starts.findIndex(s => s.id === slideId);
  if (idx < 0) return null;
  const start = starts[idx].pos;
  const end = starts[idx + 1]?.pos ?? source.length;
  return { start, end, newline };
}

export function appendSlideComment(source: string, slideId: string, text: string, author?: string): string {
  const cleanText = text.replace(/\r?\n/g, ' ').trim();
  if (!cleanText || cleanText.length > 500 || cleanText.includes(':::')) {
    throw new Error('Comment must be 1–500 characters without container markers.');
  }
  const cleanAuthor = author?.trim();
  if (cleanAuthor && (cleanAuthor.length > 60 || /["{}<>\r\n]/.test(cleanAuthor))) {
    throw new Error('Comment author must be 1–60 characters without markup or quotes.');
  }
  const range = findSlideRangeInSource(source, slideId);
  if (!range) throw new Error(`Slide ${slideId} was not found in source.`);
  const nl = range.newline;
  const header = cleanAuthor ? `:::comment{author="${cleanAuthor}"}` : ':::comment';
  const block = `${header}${nl}${cleanText}${nl}:::`;
  const slice = source.slice(range.start, range.end).trimEnd();
  const suffix = range.end < source.length ? `${nl}${nl}` : nl;
  return `${source.slice(0, range.start)}${slice}${nl}${nl}${block}${suffix}${source.slice(range.end)}`;
}

export function toggleSlideCommentResolved(source: string, slideId: string, commentIndex: number): string {
  const range = findSlideRangeInSource(source, slideId);
  if (!range) throw new Error(`Slide ${slideId} was not found in source.`);
  const slice = source.slice(range.start, range.end);
  let fence = '';
  let seen = -1;
  let updatedSlice: string | null = null;
  for (const match of slice.matchAll(/[^\r\n]*(?:\r?\n|$)/g)) {
    const raw = match[0];
    if (!raw && match.index === slice.length) break;
    const lineNoNl = raw.replace(/\r?\n$/, '');
    const lineNl = raw.slice(lineNoNl.length);
    const trimmed = lineNoNl.trim();
    const marker = /^(`{3,}|~{3,})/.exec(trimmed)?.[1];
    if (marker) {
      if (!fence) fence = marker;
      else if (marker[0] === fence[0] && marker.length >= fence.length) fence = '';
      continue;
    }
    if (fence || !/^:::comment(?:\{.*\})?$/.test(trimmed)) continue;
    seen++;
    if (seen === commentIndex) {
      const currentlyResolved = /\bresolved="true"/.test(trimmed);
      let nextHeader: string;
      if (trimmed === ':::comment') {
        nextHeader = currentlyResolved ? ':::comment' : ':::comment{resolved="true"}';
      } else {
        const inner = trimmed.slice(':::comment{'.length, -1).replace(/\s*\bresolved="(?:true|false)"/, '').trim();
        const nextInner = currentlyResolved ? inner : `${inner ? `${inner} ` : ''}resolved="true"`;
        nextHeader = nextInner ? `:::comment{${nextInner}}` : ':::comment';
      }
      const startPos = match.index ?? 0;
      updatedSlice = `${slice.slice(0, startPos)}${nextHeader}${lineNl}${slice.slice(startPos + raw.length)}`;
      break;
    }
  }
  if (updatedSlice === null) throw new Error('Comment was not found on slide.');
  return `${source.slice(0, range.start)}${updatedSlice}${source.slice(range.end)}`;
}
