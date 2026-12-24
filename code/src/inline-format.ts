export interface InlineSupSubMatch {
  readonly tag: 'sup' | 'sub';
  readonly content: string;
  readonly length: number;
}

export function matchSupOrSub(src: string, pos: number): InlineSupSubMatch | null {
  const marker = src[pos];
  if (marker !== '^' && marker !== '~') {
    return null;
  }
  // Leave ~~strikethrough~~ to markdown-it's built-in strikethrough rule
  if (src[pos + 1] === marker || (pos > 0 && src[pos - 1] === marker)) {
    return null;
  }
  const closeIdx = src.indexOf(marker, pos + 1);
  if (closeIdx <= pos + 1 || closeIdx - pos - 1 > 40) {
    return null;
  }
  if (src[closeIdx + 1] === marker) {
    return null;
  }
  const inner = src.slice(pos + 1, closeIdx);
  // Pandoc rule: no unescaped whitespace inside ~sub~ / ^sup^ so "~30 services ... ~2 MB" stays literal
  if (/\s/.test(inner) || inner.includes('<') || inner.includes('>')) {
    return null;
  }
  return {
    tag: marker === '^' ? 'sup' : 'sub',
    content: inner,
    length: closeIdx - pos + 1,
  };
}
