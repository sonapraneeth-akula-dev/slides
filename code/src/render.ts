import MarkdownIt from 'markdown-it';
import type { SlideComment } from './comments';
import type { MagnifierViewport } from './magnifier';
import katex from 'katex';
import hljs from 'highlight.js/lib/common';
import DOMPurify from 'dompurify';
import 'katex/dist/katex.min.css';
import 'highlight.js/styles/github.css';
import { parseAssetReference, parseAudioAssetReference, parseIslandAssetReference, parseVideoAssetReference, sampleImageReference, sampleImageUrl } from './sample-image-reference';
import { chartPointCount, formatChartPointAnnouncement, metadataAriaLabel, resolveChartThemeColors } from './a11y';
import { resolveLinkedChartData } from './chart-data-file';
import { buildChartAccessibleRows, buildEChartsOption } from './chart-options';
import { parseChart, parseChartOrLinkedSpec, safeMermaid, type ChartData } from './fence-validation';
import { isValidIconName, renderIconHtml } from './icons';
import { matchSupOrSub } from './inline-format';
import { parseSlideLink } from './slide-link';
import { resolveZoomTargetSlide } from './slide-zoom';
import { parseCellSpanDirective, parseTableFence, renderTableFenceHtml } from './table-fence';
import { backgroundStyles, isDarkTheme, metadataPositions, parseTypographySpacing, resolveAspectRatio, resolveTextDirection, resolveTransition, themePresets as builtInThemePresets, type BackgroundStyle, type DocumentMeta } from './slide-options';
import { buildMasterFontFaceCss, defaultMonoFontStack, defaultSansFontStack, effectiveRoleFontFamily, fontRoles } from './font-family';

export { parseChart, safeMermaid, type ChartData, type DocumentMeta };

export interface Slide {
  id: string;
  parent?: string;
  index: number;
  layout: string;
  title?: string;
  hideTitle?: boolean;
  hidden?: boolean;
  theme?: string;
  background?: string;
  backgroundImage?: string;
  backgroundScrim?: number;
  transition?: string;
  duration?: number;
  dir?: string;
  lineHeight?: number;
  paragraphGap?: number;
  letterSpacing?: number;
  eyebrow?: string;
  subtitle?: string;
  accentBar?: string;
  section?: string;
  metadata?: Record<string, string>;
  body: string;
  reveals: string[];
  revealEffects?: Record<number, string>;
  slots: Record<string, string>;
  notes?: string;
  comments?: SlideComment[];
}

export interface Stage {
  title: string;
  docMeta?: DocumentMeta;
  theme: string;
  master: Record<string, unknown>;
  slides: Slide[];
  total?: number;
  assetBase?: string;
  assetMap?: Record<string, string>;
}

export interface Deck extends Stage {
  schemaVersion: number;
  order: string[];
}

export interface Stroke {
  points?: Array<{ x: number; y: number }>;
  d?: string;
  color?: string;
  width?: number;
  tool?: string;
  step?: number;
  slideId?: string;
}

export interface PointerPosition {
  x: number;
  y: number;
}

export interface Snapshot {
  schemaVersion: number;
  sessionId: string;
  sequence: number;
  slideId: string;
  step: number;
  stage: Stage;
  overlay: {
    strokes: Stroke[];
    canRedo?: boolean;
    mode: unknown;
    laser?: PointerPosition | null;
    viewport?: MagnifierViewport | null;
  };
  ended: boolean;
}

const md = new MarkdownIt({ html: false, linkify: false, breaks: true });
const safeAssetBase = /^\/(?:api\/(?:deck-assets|public)\/|assets\/)[A-Za-z0-9/_-]+$/;
const safeDataImage = /^data:image\/(?:png|jpeg|webp|gif|svg\+xml);base64,[A-Za-z0-9+/=]+$/;
const safeDataFont = /^data:font\/(?:woff2|woff|ttf);base64,[A-Za-z0-9+/=]+$/;
const safeDataAudio = /^data:audio\/(?:mpeg|wav|ogg|mp4);base64,[A-Za-z0-9+/=]+$/;
const safeDataVideo = /^data:video\/(?:mp4|webm);base64,[A-Za-z0-9+/=]+$/;
const safeDataHtml = /^data:text\/html(?:;\s*charset=utf-8)?;base64,([A-Za-z0-9+/=]+)$/i;
md.renderer.rules.image = (tokens, index, _options, env) => {
  const token = tokens[index];
  const alt = token.content || 'Unlabelled image';
  const src = String(token.attrGet('src') ?? '');
  const context = env as { assetBase?: string; assetMap?: Record<string, string> } | undefined;
  if (src === sampleImageReference) {
    if (context?.assetMap?.[sampleImageReference]) {
      return `<img class="slide-image" alt="${md.utils.escapeHtml(alt)}" data-asset-key="${sampleImageReference}">`;
    }
    return `<img class="slide-image" src="${sampleImageUrl}" alt="${md.utils.escapeHtml(alt)}" loading="lazy">`;
  }
  const rel = parseAssetReference(src);
  if (rel && context?.assetMap?.[rel]) {
    return `<img class="slide-image" alt="${md.utils.escapeHtml(alt)}" data-asset-key="${md.utils.escapeHtml(rel)}">`;
  }
  const assetBase = context?.assetBase;
  if (rel && assetBase && safeAssetBase.test(assetBase)) {
    const encoded = rel.split('/').map(encodeURIComponent).join('/');
    return `<img class="slide-image" src="${assetBase}/${encoded}" alt="${md.utils.escapeHtml(alt)}" data-asset-alt="${md.utils.escapeHtml(alt)}">`;
  }
  return `<span class="asset-fallback" role="img" aria-label="${md.utils.escapeHtml(alt)}">Image unavailable: ${md.utils.escapeHtml(alt)}</span>`;
};
const escapeHtml = md.utils.escapeHtml;

// Code fence meta follows the MDX/rehype-pretty-code convention: ```ts title="app.ts" showLineNumbers {2,4-5}
export function fenceMeta(info: string): { language: string; title?: string; morph?: string; lineNumbers: boolean; marked: Set<number> } {
  const language = /^[^\s{]*/.exec(info.trim())![0].toLowerCase();
  const marked = new Set<number>();
  for (const range of /\{([\d,\s-]+)\}/.exec(info)?.[1].split(',') ?? []) {
    const [from, to = from] = range.split('-').map(value => Number(value.trim()));
    for (let line = from; line >= 1 && line <= Math.min(to, from + 500); line++) marked.add(line);
  }
  return {
    language,
    title: /\btitle="([^"]{1,120})"/.exec(info)?.[1],
    morph: /\bmorph="([A-Za-z][\w-]{0,60})"/.exec(info)?.[1],
    lineNumbers: /\bshowLineNumbers\b/.test(info),
    marked,
  };
}

function terminal(content: string, title?: string, morphAttr = ''): string {
  const lines = content.replace(/\n$/, '').split('\n').map(line => line.startsWith('$ ')
    ? `<span class="terminal-command"><span class="terminal-prompt" aria-hidden="true">$ </span>${escapeHtml(line.slice(2))}</span>`
    : `<span class="terminal-output">${escapeHtml(line)}</span>`);
  return `<figure class="terminal"${morphAttr}><figcaption><span class="terminal-dots" aria-hidden="true"><i></i><i></i><i></i></span>${escapeHtml(title || 'Terminal')}</figcaption><pre><code>${lines.join('\n')}</code></pre></figure>`;
}

md.renderer.rules.fence = (tokens, index) => {
  const token = tokens[index];
  const { language, title, morph, lineNumbers, marked } = fenceMeta(token.info);
  const morphKey = morph || (title ? `code-${title}` : '');
  const morphAttr = morphKey ? ` data-morph-id="${escapeHtml(morphKey)}"` : '';
  if (language === 'mermaid' || language === 'chart') {
    return `<div class="special-fence" data-kind="${language}" data-source="${encodeURIComponent(token.content)}"${morphAttr}></div>`;
  }
  if (language === 'table') {
    try {
      return renderTableFenceHtml(parseTableFence(token.content, token.info));
    } catch (error) {
      return `<p class="render-fallback" role="note">Table could not be rendered: ${escapeHtml(error instanceof Error ? error.message : 'invalid CSV')}</p>`;
    }
  }
  if (language === 'terminal') return terminal(token.content, title, morphAttr);
  const code = hljs.getLanguage(language) && token.content.length < 30_000
    ? hljs.highlight(token.content, { language, ignoreIllegals: true }).value
    : escapeHtml(token.content);
  if (!title && !morph && !language && !lineNumbers && !marked.size) return `<pre><code class="hljs">${code}</code></pre>`;
  const count = token.content.replace(/\n$/, '').split('\n').length;
  const header = title || language
    ? `<figcaption class="code-header">${title ? `<span class="code-file">${escapeHtml(title)}</span>` : ''}${language ? `<span class="code-lang">${escapeHtml(language)}</span>` : ''}</figcaption>`
    : '';
  const gutter = lineNumbers ? `<span class="code-gutter" aria-hidden="true">${Array.from({ length: count }, (_, line) => line + 1).join('\n')}</span>` : '';
  const marks = [...marked].filter(line => line <= count).map(line => `<span class="code-mark" style="--line: ${line - 1}"></span>`).join('');
  return `<figure class="code-block"${morphAttr}>${header}<pre>${gutter}<code class="hljs">${marks}${code}</code></pre></figure>`;
};

// Static MDX-style components: attributes are plain strings, never evaluated.
const componentTag = /^<(Banner|Box|Cards|Card|Col|Callout|Flow|Lane|Steps|StepItem|Step|Panels|Panel|Split|Stack|SectionLabel|BadgeList|BadgeRow|Table)((?:\s+[a-z]+="[^"<{}]*")*)\s*>$/;
const arrowTag = /^<Arrow((?:\s+[a-z]+="[^"<{}]*")+)\s*\/>$/;
const statTag = /^<Stat((?:\s+[a-z]+="[^"<{}]*")+)\s*\/>$/;
const calloutTypes: Record<string, string> = { note: 'Note', tip: 'Tip', warning: 'Warning' };
const cardTones = new Set(['blue', 'teal', 'green', 'amber', 'red', 'purple', 'dark']);
const splitRatios = new Set(['50-50', '56-44', '58-42', '48-52', '60-40', '40-60']);
md.block.ruler.before('fence', 'banner_stat', (state, start, _end, silent) => {
  const text = state.src.slice(state.bMarks[start] + state.tShift[start], state.eMarks[start]).trim();
  const match = statTag.exec(text);
  if (!match) return false;
  const attrs = Object.fromEntries([...match[1].matchAll(/([a-z]+)="([^"]*)"/g)].map(item => [item[1], item[2]]));
  if (!attrs.value && !attrs.label) return false;
  if (silent) return true;
  const token = state.push('banner_stat', 'div', 0);
  token.meta = attrs;
  token.map = [start, start + 1];
  state.line = start + 1;
  return true;
}, { alt: ['paragraph', 'reference', 'blockquote', 'list'] });
md.renderer.rules.banner_stat = (tokens, index) => {
  const meta = tokens[index].meta as Record<string, string>;
  const tone = ['teal', 'blue', 'amber', 'green', 'red', 'purple'].includes(meta.tone) ? meta.tone : 'teal';
  return `<div class="banner-stat" data-tone="${tone}"><div class="banner-stat-value">${escapeHtml(meta.value || '')}</div><div class="banner-stat-label">${escapeHtml(meta.label || '')}</div></div>`;
};
md.block.ruler.before('fence', 'flow_arrow', (state, start, _end, silent) => {
  const text = state.src.slice(state.bMarks[start] + state.tShift[start], state.eMarks[start]).trim();
  const match = arrowTag.exec(text);
  if (!match) return false;
  const attrs = Object.fromEntries([...match[1].matchAll(/([a-z]+)="([^"]*)"/g)].map(item => [item[1], item[2]]));
  if (!attrs.from || !attrs.to || !/^[A-Za-z][\w-]*$/.test(attrs.from) || !/^[A-Za-z][\w-]*$/.test(attrs.to)) return false;
  if (silent) return true;
  const token = state.push('flow_arrow', 'span', 0);
  token.meta = {
    from: attrs.from,
    to: attrs.to,
    style: attrs.style === 'dashed' ? 'dashed' : 'solid',
    animate: attrs.animate === 'draw' ? 'draw' : '',
  };
  token.map = [start, start + 1];
  state.line = start + 1;
  return true;
}, { alt: ['paragraph', 'reference', 'blockquote', 'list'] });
md.renderer.rules.flow_arrow = (tokens, index) => {
  const { from, to, style, animate } = tokens[index].meta as { from: string; to: string; style: string; animate?: string };
  const animAttr = animate === 'draw' ? ' data-animate="draw"' : '';
  return `<span class="flow-arrow-spec" data-from="${escapeHtml(from)}" data-to="${escapeHtml(to)}" data-style="${escapeHtml(style)}"${animAttr} hidden></span>`;
};
md.block.ruler.before('fence', 'component', (state, start, end, silent) => {
  const lineText = (line: number) => state.src.slice(state.bMarks[line] + state.tShift[line], state.eMarks[line]).trim();
  const open = componentTag.exec(lineText(start));
  if (!open) return false;
  const name = open[1];
  let depth = 1;
  let next = start;
  while (++next < end) {
    const text = lineText(next);
    if (componentTag.exec(text)?.[1] === name) depth++;
    else if (text === `</${name}>` && --depth === 0) break;
  }
  if (next >= end) return false;
  if (silent) return true;
  const opening = state.push('component_open', 'div', 1);
  opening.info = name;
  opening.meta = Object.fromEntries([...open[2].matchAll(/([a-z]+)="([^"]*)"/g)].map(match => [match[1], match[2]]));
  opening.map = [start, next + 1];
  const { lineMax, parentType } = state;
  state.lineMax = next;
  state.parentType = 'blockquote';
  state.md.block.tokenize(state, start + 1, next);
  state.lineMax = lineMax;
  state.parentType = parentType;
  const closing = state.push('component_close', 'div', -1);
  closing.info = name;
  closing.meta = opening.meta;
  state.line = next + 1;
  return true;
}, { alt: ['paragraph', 'reference', 'blockquote', 'list'] });
md.renderer.rules.component_open = (tokens, index) => {
  const { info: name, meta } = tokens[index] as { info: string; meta: Record<string, string> };
  const morphAttr = meta.id && /^[A-Za-z][\w-]*$/.test(meta.id) ? ` data-morph-id="${escapeHtml(meta.id)}"` : '';
  if (name === 'Banner') {
    const tagHtml = meta.tag ? `<span class="banner-tag">${escapeHtml(meta.tag)}</span>` : '';
    const kickerHtml = meta.kicker ? `<span class="banner-kicker">${escapeHtml(meta.kicker)}</span>` : '';
    const eyebrowRow = tagHtml || kickerHtml ? `<div class="slide-banner-eyebrow">${tagHtml}${kickerHtml}</div>` : '';
    const titleHtml = meta.title ? `<h1 class="banner-title">${escapeHtml(meta.title)}</h1>` : '';
    return `<header class="slide-banner"${morphAttr}><div class="slide-banner-main">${eyebrowRow}${titleHtml}</div><div class="slide-banner-stats">`;
  }
  if (name === 'Box') {
    const toneAttr = cardTones.has(meta.tone) && meta.tone !== 'dark' ? ` data-tone="${meta.tone}"` : '';
    const titleHtml = meta.title ? `<p class="note-box-title">${escapeHtml(meta.title)}</p>` : '';
    return `<div class="note-box"${toneAttr}${morphAttr}>${titleHtml}`;
  }
  if (name === 'Cards') {
    const cols = ['2', '3', '4'].includes(meta.columns) ? ` data-columns="${meta.columns}"` : '';
    return `<div class="component-cards"${cols}>`;
  }
  if (name === 'Table') {
    const variant = ['striped', 'bordered', 'compact', 'minimal'].includes(meta.variant) ? meta.variant : 'striped';
    const toneAttr = cardTones.has(meta.tone) && meta.tone !== 'dark' ? ` data-tone="${meta.tone}"` : '';
    const captionHtml = meta.caption ? `<p class="table-caption">${escapeHtml(meta.caption)}</p>` : '';
    return `<div class="slide-table-wrap" data-variant="${variant}"${toneAttr}>${captionHtml}`;
  }
  if (name === 'Card') {
    const toneAttr = cardTones.has(meta.tone) ? ` data-tone="${meta.tone}"` : '';
    const accentAttr = meta.accent === 'top' ? ' data-accent="top"' : '';
    const variantAttr = meta.variant === 'strip' ? ' data-variant="strip"' : '';
    const sideLabelHtml = meta.sidelabel
      ? `<div class="card-sidelabel">${meta.sidelabel.split('|').map(part => `<span>${escapeHtml(part.trim())}</span>`).join('')}</div>`
      : '';
    const eyebrowHtml = meta.eyebrow ? `<div class="card-eyebrow">${escapeHtml(meta.eyebrow)}</div>` : '';
    const statHtml = meta.stat ? `<div class="card-stat">${escapeHtml(meta.stat)}</div>` : '';
    const badgeTone = meta.badgetone && ['red', 'amber', 'blue', 'green', 'teal', 'purple', 'muted'].includes(meta.badgetone)
      ? meta.badgetone
      : (meta.tone && meta.tone !== 'dark' ? meta.tone : 'blue');
    const badgePill = meta.badge ? `<span class="ui-badge" data-tone="${escapeHtml(badgeTone)}">${escapeHtml(meta.badge)}</span>` : '';
    const numHtml = meta.num ? `<span class="card-num">${escapeHtml(meta.num)}</span>` : '';
    const iconHtml = meta.icon && isValidIconName(meta.icon.trim().toLowerCase())
      ? renderIconHtml({ name: meta.icon, tone: meta.tone && meta.tone !== 'dark' ? meta.tone : 'accent' })
      : '';
    const titleEl = meta.title ? `<p class="component-title">${escapeHtml(meta.title)}</p>` : '';
    const headerBlock = meta.badgerow === 'right' || numHtml || iconHtml
      ? `<div class="card-head-bar"><div class="card-head-left">${iconHtml}${numHtml}${titleEl}</div>${badgePill}</div>`
      : badgePill && meta.badgerow === 'inline'
        ? `<div class="card-head-inline">${badgePill}${titleEl}</div>`
        : `${badgePill ? `<div class="card-badge-top">${badgePill}</div>` : ''}${titleEl}`;
    const orderedHead = meta.statpos === 'below'
      ? `${eyebrowHtml}${headerBlock}${statHtml}`
      : `${eyebrowHtml}${statHtml}${headerBlock}`;
    const subHtml = meta.subtitle ? `<div class="card-subtitle">${escapeHtml(meta.subtitle)}</div>` : '';
    const colsOpen = ['2', '3', '4'].includes(meta.columns) ? `<div class="card-cols" data-columns="${meta.columns}">` : '';
    return `<section class="component-card"${toneAttr}${accentAttr}${variantAttr}${morphAttr}>${sideLabelHtml}${orderedHead}${subHtml}${colsOpen}`;
  }
  if (name === 'Col') {
    const titleHtml = meta.title ? `<p class="card-col-title">${escapeHtml(meta.title)}</p>` : '';
    return `<div class="card-col">${titleHtml}`;
  }
  if (name === 'SectionLabel') return '<div class="section-divider">';
  if (name === 'BadgeList') return '<div class="badge-list">';
  if (name === 'BadgeRow') {
    const tone = ['red', 'amber', 'blue', 'green', 'teal', 'purple', 'muted'].includes(meta.tone) ? meta.tone : 'blue';
    const pill = `<span class="ui-badge badge-row-pill" data-tone="${tone}">${escapeHtml(meta.label || '')}</span>`;
    return `<div class="badge-row">${pill}<div class="badge-row-desc">`;
  }
  if (name === 'Split') {
    const ratio = splitRatios.has(meta.ratio) ? meta.ratio : '50-50';
    return `<div class="slide-split" data-ratio="${ratio}">`;
  }
  if (name === 'Stack') return '<div class="slide-stack">';
  if (name === 'Steps') return '<div class="pillar-steps">';
  if (name === 'StepItem') {
    const toneAttr = cardTones.has(meta.tone) && meta.tone !== 'dark' ? ` data-tone="${meta.tone}"` : ' data-tone="teal"';
    const numHtml = meta.num ? `<span class="pillar-num">${escapeHtml(meta.num)}</span>` : '';
    const titleHtml = meta.title ? `<p class="pillar-title">${escapeHtml(meta.title)}</p>` : '';
    return `<div class="pillar-step"${toneAttr}>${numHtml}<div class="pillar-body">${titleHtml}`;
  }
  if (name === 'Panels') return '<div class="showcase-panels">';
  if (name === 'Panel') {
    const parsedHref = meta.href ? parseSlideLink(meta.href) : { kind: 'invalid' as const };
    const linkHtml = parsedHref.kind === 'external'
      ? ` <span class="panel-sep">—</span> <a href="${escapeHtml(parsedHref.href)}" rel="noopener noreferrer" target="_blank">${escapeHtml(meta.link || parsedHref.href)}</a>`
      : parsedHref.kind === 'slide'
        ? ` <span class="panel-sep">—</span> <a class="slide-jump-link" data-slide-jump="${escapeHtml(parsedHref.slideId)}" href="${escapeHtml(parsedHref.href)}">${escapeHtml(meta.link || parsedHref.href)}</a>`
        : '';
    const headerHtml = meta.title || linkHtml
      ? `<header class="panel-header">${meta.title ? `<strong>${escapeHtml(meta.title)}</strong>` : ''}${linkHtml}</header>`
      : '';
    return `<section class="showcase-panel">${headerHtml}<div class="panel-body">`;
  }
  if (name === 'Flow') {
    const layoutAttr = meta.layout === 'rows' ? ' data-layout="rows"' : '';
    const variantAttr = ['plain', 'compact'].includes(meta.variant) ? ` data-variant="${meta.variant}"` : '';
    const toneAttr = ['blue', 'teal'].includes(meta.tone) ? ` data-tone="${meta.tone}"` : '';
    const animAttr = meta.animate === 'draw' ? ' data-animate="draw"' : '';
    return `<div class="flow-board"${layoutAttr}${variantAttr}${toneAttr}${animAttr}><div class="flow-lanes">`;
  }
  if (name === 'Lane') {
    const toneAttr = cardTones.has(meta.tone) && meta.tone !== 'dark' ? ` data-tone="${meta.tone}"` : '';
    const titleHtml = meta.title ? `<p class="flow-lane-title">${escapeHtml(meta.title)}</p>` : '';
    const headHtml = meta.subtitle
      ? `<div class="flow-lane-head">${titleHtml}<p class="flow-lane-subtitle">${escapeHtml(meta.subtitle)}</p></div>`
      : titleHtml;
    return `<section class="flow-lane"${toneAttr}>${headHtml}<div class="flow-lane-steps">`;
  }
  if (name === 'Step') {
    const idAttr = meta.id && /^[A-Za-z][\w-]*$/.test(meta.id) ? ` data-step-id="${escapeHtml(meta.id)}"` : '';
    const toneAttr = (meta.tone === 'accent' || meta.tone === 'slate' || (cardTones.has(meta.tone) && meta.tone !== 'dark'))
      ? ` data-tone="${meta.tone}"` : '';
    const numHtml = meta.num ? `<span class="flow-step-num">${escapeHtml(meta.num)}</span>` : '';
    const titleHtml = meta.title ? `<p class="flow-step-title">${escapeHtml(meta.title)}</p>` : '';
    const headHtml = numHtml ? `<div class="flow-step-head">${numHtml}${titleHtml}</div>` : titleHtml;
    const badgeHtml = meta.badge ? `<span class="flow-step-badge">${escapeHtml(meta.badge)}</span>` : '';
    return `<article class="flow-step"${idAttr}${toneAttr}>${headHtml}${badgeHtml}`;
  }
  const type = calloutTypes[meta.type] ? meta.type : 'note';
  return `<aside class="callout" data-type="${type}"${morphAttr}><p class="component-title">${escapeHtml(meta.title || calloutTypes[type])}</p>`;
};
md.renderer.rules.component_close = (tokens, index) => {
  const name = tokens[index].info;
  if (name === 'Banner') return '</div></header>';
  if (name === 'Box' || name === 'Cards' || name === 'Panels' || name === 'Split' || name === 'Stack' || name === 'Steps' || name === 'Col' || name === 'SectionLabel' || name === 'BadgeList' || name === 'Table') return '</div>';
  if (name === 'Flow' || name === 'StepItem' || name === 'BadgeRow') return '</div></div>';
  if (name === 'Card') {
    const meta = (tokens[index].meta ?? {}) as Record<string, string>;
    const colsClose = ['2', '3', '4'].includes(meta.columns) ? '</div>' : '';
    const footerHtml = meta.footer ? `<footer class="card-footer">${escapeHtml(meta.footer)}</footer>` : '';
    return `${colsClose}${footerHtml}</section>`;
  }
  if (name === 'Panel') {
    const meta = (tokens[index].meta ?? {}) as Record<string, string>;
    const footerHtml = meta.footer ? `<footer class="panel-footer">${escapeHtml(meta.footer)}</footer>` : '';
    return `</div>${footerHtml}</section>`;
  }
  if (name === 'Lane') return '</div></section>';
  if (name === 'Step') return '</article>';
  return '</aside>';
};

md.inline.ruler.before('escape', 'mark_note', (state, silent) => {
  if (state.src.charCodeAt(state.pos) !== 0x3c) return false;
  const match = /^<Mark(?:\s+note="([^"<>{}]{1,200})")?\s*>([^<]{1,500})<\/Mark>/.exec(state.src.slice(state.pos));
  if (!match) return false;
  if (!silent) {
    const token = state.push('mark_note', '', 0);
    token.content = match[2];
    token.meta = { note: match[1] };
  }
  state.pos += match[0].length;
  return true;
});
md.renderer.rules.mark_note = (tokens, index) => {
  const { content, meta } = tokens[index];
  const note = (meta as { note?: string } | null)?.note;
  const marked = `<mark class="highlight">${md.renderInline(content)}</mark>`;
  return note ? `<span class="highlight-group">${marked}<span class="highlight-note">${escapeHtml(note)}</span></span>` : marked;
};
md.inline.ruler.before('escape', 'status_note', (state, silent) => {
  if (state.src.charCodeAt(state.pos) !== 0x3c) return false;
  const match = /^<Status(?:\s+tone="(ok|accent|muted|red|amber|blue|green|teal|purple)")?\s*>([^<]{1,500})<\/Status>/.exec(state.src.slice(state.pos));
  if (!match) return false;
  if (!silent) {
    const token = state.push('status_note', '', 0);
    token.content = match[2];
    token.meta = { tone: match[1] || 'ok' };
  }
  state.pos += match[0].length;
  return true;
});
md.renderer.rules.status_note = (tokens, index) => {
  const { content, meta } = tokens[index];
  const tone = (meta as { tone?: string } | null)?.tone || 'ok';
  return `<span class="flow-status" data-tone="${escapeHtml(tone)}">${md.renderInline(content)}</span>`;
};
md.inline.ruler.before('escape', 'badge_pill', (state, silent) => {
  if (state.src.charCodeAt(state.pos) !== 0x3c) return false;
  const match = /^<Badge(?:\s+tone="(red|amber|blue|green|teal|purple|muted)")?\s*>([^<]{1,200})<\/Badge>/.exec(state.src.slice(state.pos));
  if (!match) return false;
  if (!silent) {
    const token = state.push('badge_pill', '', 0);
    token.content = match[2];
    token.meta = { tone: match[1] || 'blue' };
  }
  state.pos += match[0].length;
  return true;
});
md.renderer.rules.badge_pill = (tokens, index) => {
  const { content, meta } = tokens[index];
  const tone = (meta as { tone?: string } | null)?.tone || 'blue';
  return `<span class="ui-badge" data-tone="${escapeHtml(tone)}">${md.renderInline(content)}</span>`;
};
md.inline.ruler.before('escape', 'icon_inline', (state, silent) => {
  if (state.src.charCodeAt(state.pos) !== 0x3c) return false;
  const match = /^<Icon((?:\s+[a-z]+="[^"<>{}]*")+)\s*\/>/.exec(state.src.slice(state.pos));
  if (!match) return false;
  const attrs = Object.fromEntries([...match[1].matchAll(/([a-z]+)="([^"]*)"/g)].map(item => [item[1], item[2]]));
  if (!attrs.name) return false;
  if (!silent) {
    const token = state.push('icon_inline', '', 0);
    token.meta = attrs;
  }
  state.pos += match[0].length;
  return true;
});
md.renderer.rules.icon_inline = (tokens, index) => {
  const meta = (tokens[index].meta ?? {}) as Record<string, string>;
  return renderIconHtml({
    name: meta.name ?? '',
    tone: meta.tone,
    size: meta.size,
    label: meta.label,
  });
};
md.inline.ruler.before('escape', 'slide_zoom_inline', (state, silent) => {
  if (state.src.charCodeAt(state.pos) !== 0x3c) return false;
  const match = /^<(SlideZoom|SectionZoom)((?:\s+[a-z]+="[^"<>{}]*")+)\s*\/>/.exec(state.src.slice(state.pos));
  if (!match) return false;
  const tag = match[1];
  const attrs = Object.fromEntries([...match[2].matchAll(/([a-z]+)="([^"]*)"/g)].map(item => [item[1], item[2]]));
  if (tag === 'SlideZoom' && !attrs.to) return false;
  if (tag === 'SectionZoom' && !attrs.section && !attrs.to) return false;
  if (!silent) {
    const token = state.push('slide_zoom_inline', '', 0);
    token.meta = {
      kind: tag === 'SectionZoom' && attrs.section ? 'section' : 'slide',
      target: (tag === 'SectionZoom' ? (attrs.section || attrs.to) : attrs.to).trim(),
      title: attrs.title?.trim() || '',
      tone: attrs.tone?.trim() || '',
    };
  }
  state.pos += match[0].length;
  return true;
});
md.renderer.rules.slide_zoom_inline = (tokens, index) => {
  const meta = (tokens[index].meta ?? {}) as { kind: string; target: string; title: string; tone: string };
  const toneAttr = meta.tone && ['blue', 'teal', 'green', 'amber', 'red', 'purple'].includes(meta.tone)
    ? ` data-tone="${escapeHtml(meta.tone)}"` : '';
  const titleAttr = meta.title ? ` data-zoom-title="${escapeHtml(meta.title)}"` : '';
  return `<span class="slide-zoom-placeholder" data-zoom-kind="${escapeHtml(meta.kind)}" data-zoom-target="${escapeHtml(meta.target)}"${titleAttr}${toneAttr}></span>`;
};
md.inline.ruler.before('escape', 'audio_inline', (state, silent) => {
  if (state.src.charCodeAt(state.pos) !== 0x3c) return false;
  const match = /^<Audio((?:\s+[a-z]+="[^"<>{}]*")+)\s*\/>/.exec(state.src.slice(state.pos));
  if (!match) return false;
  const attrs = Object.fromEntries([...match[1].matchAll(/([a-z]+)="([^"]*)"/g)].map(item => [item[1], item[2]]));
  if (!attrs.src) return false;
  if (!silent) {
    const token = state.push('audio_inline', '', 0);
    token.meta = attrs;
  }
  state.pos += match[0].length;
  return true;
});
md.renderer.rules.audio_inline = (tokens, index, _options, env) => {
  const meta = (tokens[index].meta ?? {}) as Record<string, string>;
  const rel = parseAudioAssetReference(meta.src ?? '');
  const label = meta.title?.trim() || rel || 'Audio clip';
  const context = env as { assetBase?: string; assetMap?: Record<string, string> } | undefined;
  if (!rel) {
    return `<span class="asset-fallback" role="note">Audio unavailable: ${escapeHtml(label)}</span>`;
  }
  const loopAttr = meta.loop === 'true' ? ' loop' : '';
  const captionHtml = `<span class="slide-audio-title">${escapeHtml(label)}</span>`;
  if (context?.assetMap?.[rel]) {
    return `<span class="slide-audio">${captionHtml}<audio class="slide-audio-el" controls preload="metadata"${loopAttr} data-audio-key="${escapeHtml(rel)}" aria-label="${escapeHtml(label)}"></audio></span>`;
  }
  if (context?.assetBase && safeAssetBase.test(context.assetBase)) {
    const encoded = rel.split('/').map(encodeURIComponent).join('/');
    return `<span class="slide-audio">${captionHtml}<audio class="slide-audio-el" controls preload="metadata"${loopAttr} src="${context.assetBase}/${encoded}" aria-label="${escapeHtml(label)}"></audio></span>`;
  }
  return `<span class="asset-fallback" role="note">Audio unavailable: ${escapeHtml(label)}</span>`;
};
md.inline.ruler.before('escape', 'video_inline', (state, silent) => {
  if (state.src.charCodeAt(state.pos) !== 0x3c) return false;
  const match = /^<Video((?:\s+[a-z]+="[^"<>{}]*")+)\s*\/>/.exec(state.src.slice(state.pos));
  if (!match) return false;
  const attrs = Object.fromEntries([...match[1].matchAll(/([a-z]+)="([^"]*)"/g)].map(item => [item[1], item[2]]));
  if (!attrs.src) return false;
  if (!silent) {
    const token = state.push('video_inline', '', 0);
    token.meta = attrs;
  }
  state.pos += match[0].length;
  return true;
});
md.renderer.rules.video_inline = (tokens, index, _options, env) => {
  const meta = (tokens[index].meta ?? {}) as Record<string, string>;
  const rel = parseVideoAssetReference(meta.src ?? '');
  const label = meta.title?.trim() || rel || 'Video clip';
  const context = env as { assetBase?: string; assetMap?: Record<string, string> } | undefined;
  if (!rel) {
    return `<span class="asset-fallback" role="note">Video unavailable: ${escapeHtml(label)}</span>`;
  }
  const loopAttr = meta.loop === 'true' ? ' loop' : '';
  const mutedAttr = meta.muted === 'true' || meta.autoplay === 'true' ? ' muted' : '';
  const autoplayAttr = meta.autoplay === 'true' ? ' autoplay' : '';
  const titleHtml = meta.title?.trim() ? `<span class="slide-video-title">${escapeHtml(label)}</span>` : '';

  let posterVideoAttr = '';
  let printFallbackHtml = `<span class="slide-video-print-card">▶ Video: ${escapeHtml(label)}</span>`;
  if (meta.poster) {
    if (meta.poster === sampleImageReference) {
      if (context?.assetMap?.[sampleImageReference]) {
        posterVideoAttr = ` data-poster-key="${escapeHtml(sampleImageReference)}"`;
        printFallbackHtml = `<img class="slide-video-poster-print" data-poster-key="${escapeHtml(sampleImageReference)}" alt="${escapeHtml(label)}" />`;
      } else {
        posterVideoAttr = ` poster="${sampleImageUrl}"`;
        printFallbackHtml = `<img class="slide-video-poster-print" src="${sampleImageUrl}" alt="${escapeHtml(label)}" />`;
      }
    } else {
      const posterRel = parseAssetReference(meta.poster);
      if (posterRel) {
        if (context?.assetMap?.[posterRel]) {
          posterVideoAttr = ` data-poster-key="${escapeHtml(posterRel)}"`;
          printFallbackHtml = `<img class="slide-video-poster-print" data-poster-key="${escapeHtml(posterRel)}" alt="${escapeHtml(label)}" />`;
        } else if (context?.assetBase && safeAssetBase.test(context.assetBase)) {
          const encodedPoster = posterRel.split('/').map(encodeURIComponent).join('/');
          const posterHref = `${context.assetBase}/${encodedPoster}`;
          posterVideoAttr = ` poster="${posterHref}"`;
          printFallbackHtml = `<img class="slide-video-poster-print" src="${posterHref}" alt="${escapeHtml(label)}" />`;
        }
      }
    }
  }

  if (context?.assetMap?.[rel]) {
    return `<span class="slide-video">${titleHtml}<video class="slide-video-el" controls preload="metadata" playsinline${loopAttr}${mutedAttr}${autoplayAttr}${posterVideoAttr} data-video-key="${escapeHtml(rel)}" aria-label="${escapeHtml(label)}"></video>${printFallbackHtml}</span>`;
  }
  if (context?.assetBase && safeAssetBase.test(context.assetBase)) {
    const encoded = rel.split('/').map(encodeURIComponent).join('/');
    return `<span class="slide-video">${titleHtml}<video class="slide-video-el" controls preload="metadata" playsinline${loopAttr}${mutedAttr}${autoplayAttr}${posterVideoAttr} src="${context.assetBase}/${encoded}" aria-label="${escapeHtml(label)}"></video>${printFallbackHtml}</span>`;
  }
  return `<span class="asset-fallback" role="note">Video unavailable: ${escapeHtml(label)}</span>`;
};
md.inline.ruler.before('escape', 'sandbox_inline', (state, silent) => {
  if (state.src.charCodeAt(state.pos) !== 0x3c) return false;
  const match = /^<Sandbox((?:\s+[a-z]+="[^"<>{}]*")+)\s*\/>/.exec(state.src.slice(state.pos));
  if (!match) return false;
  const attrs = Object.fromEntries([...match[1].matchAll(/([a-z]+)="([^"]*)"/g)].map(item => [item[1], item[2]]));
  if (!attrs.src) return false;
  if (!silent) {
    const token = state.push('sandbox_inline', '', 0);
    token.meta = attrs;
  }
  state.pos += match[0].length;
  return true;
});
md.renderer.rules.sandbox_inline = (tokens, index) => {
  const meta = (tokens[index].meta ?? {}) as Record<string, string>;
  const rel = parseIslandAssetReference(meta.src ?? '');
  const label = meta.title?.trim() || rel || meta.src || 'Interactive island';
  if (!rel) {
    return `<span class="asset-fallback" role="note">Sandbox island unavailable: ${escapeHtml(label)}</span>`;
  }
  const parsedHeight = Number(meta.height);
  const clampedHeight = Number.isFinite(parsedHeight) && parsedHeight >= 100 && parsedHeight <= 720
    ? Math.round(parsedHeight)
    : 240;
  return `<span class="slide-sandbox-placeholder" data-sandbox-src="${escapeHtml(rel)}" data-sandbox-title="${escapeHtml(label)}" data-sandbox-height="${clampedHeight}"></span>`;
};
md.renderer.rules.link_open = (tokens, index, options, _env, self) => {
  const rawHref = String(tokens[index].attrGet('href') ?? '');
  const parsed = parseSlideLink(rawHref);
  if (parsed.kind === 'slide') {
    tokens[index].attrSet('href', parsed.href);
    tokens[index].attrSet('data-slide-jump', parsed.slideId);
    tokens[index].attrSet('class', 'slide-jump-link');
  } else if (parsed.kind === 'external') {
    tokens[index].attrSet('href', parsed.href);
    tokens[index].attrSet('rel', 'noopener noreferrer');
    tokens[index].attrSet('target', '_blank');
  } else {
    tokens[index].attrSet('href', '#');
    tokens[index].attrSet('aria-disabled', 'true');
    tokens[index].attrSet('class', 'slide-invalid-link');
  }
  return self.renderToken(tokens, index, options);
};
md.inline.ruler.before('escape', 'math_inline', (state, silent) => {
  if (state.src[state.pos] !== '$' || state.src[state.pos + 1] === '$') return false;
  const end = state.src.indexOf('$', state.pos + 1);
  if (end <= state.pos + 1 || end - state.pos > 1000) return false;
  if (!silent) {
    const token = state.push('math_inline', '', 0);
    token.content = state.src.slice(state.pos + 1, end);
  }
  state.pos = end + 1;
  return true;
});
md.renderer.rules.math_inline = (tokens, index) => {
  try {
    return katex.renderToString(tokens[index].content, { throwOnError: true, trust: false, maxExpand: 200 });
  } catch {
    return `<span class="render-fallback" role="note">Math could not be rendered: ${md.utils.escapeHtml(tokens[index].content)}</span>`;
  }
};
md.inline.ruler.after('math_inline', 'sup_sub', (state, silent) => {
  const matched = matchSupOrSub(state.src, state.pos);
  if (!matched) return false;
  if (!silent) {
    const token = state.push('sup_sub', matched.tag, 0);
    token.content = matched.content;
    token.info = matched.tag;
  }
  state.pos += matched.length;
  return true;
});
md.renderer.rules.sup_sub = (tokens, index) => {
  const tag = tokens[index].info === 'sup' ? 'sup' : 'sub';
  return `<${tag}>${escapeHtml(tokens[index].content)}</${tag}>`;
};
md.block.ruler.before('fence', 'math_block', (state, start, end, silent) => {
  const first = state.bMarks[start] + state.tShift[start];
  if (!state.src.slice(first, state.eMarks[start]).trim().startsWith('$$')) return false;
  let next = start;
  let content = state.src.slice(first, state.eMarks[start]).trim().slice(2);
  if (!content.endsWith('$$')) {
    while (++next < end) {
      const line = state.src.slice(state.bMarks[next], state.eMarks[next]);
      content += '\n' + line;
      if (line.trim().endsWith('$$')) break;
    }
    if (next >= end) return false;
  }
  if (!silent) {
    const token = state.push('math_block', '', 0);
    token.content = content.replace(/\$\$$/, '').trim();
    token.map = [start, next + 1];
  }
  state.line = next + 1;
  return true;
});
md.renderer.rules.math_block = (tokens, index) => {
  try {
    return katex.renderToString(tokens[index].content, { displayMode: true, throwOnError: true, trust: false, maxExpand: 200 });
  } catch {
    return `<p class="render-fallback" role="note">Math could not be rendered: ${md.utils.escapeHtml(tokens[index].content)}</p>`;
  }
};

function enhanceMarkdownTables(root: HTMLElement): void {
  for (const cell of root.querySelectorAll<HTMLTableCellElement>('th, td')) {
    const styleAlign = cell.style.textAlign;
    if (styleAlign === 'left' || styleAlign === 'center' || styleAlign === 'right') {
      cell.dataset.align = styleAlign;
    }
    const raw = cell.textContent ?? '';
    if (!raw.startsWith('{')) continue;
    try {
      const spec = parseCellSpanDirective(raw);
      if (spec.skip) {
        cell.remove();
        continue;
      }
      if (spec.colspan > 1 || spec.rowspan > 1) {
        if (spec.colspan > 1) cell.colSpan = spec.colspan;
        if (spec.rowspan > 1) cell.rowSpan = spec.rowspan;
        const firstTextNode = [...cell.childNodes].find(node => node.nodeType === Node.TEXT_NODE);
        if (firstTextNode && firstTextNode.textContent) {
          firstTextNode.textContent = firstTextNode.textContent.replace(/^\s*\{(?:(?:colspan|rowspan)=\d+\s*)+\}\s*/, '');
        }
      }
    } catch { /* keep literal cell text when malformed */ }
  }
}

export function markdown(source: string, assetBase?: string, assetMap?: Record<string, string>): HTMLElement {
  const element = document.createElement('div');
  element.className = 'slide-markdown';
  element.innerHTML = DOMPurify.sanitize(md.render(source, { assetBase, assetMap }), {
    ADD_TAGS: ['audio', 'video'],
    ADD_ATTR: ['target', 'data-slide-jump', 'data-align', 'data-zoom-kind', 'data-zoom-target', 'data-zoom-title', 'data-morph-id', 'controls', 'preload', 'loop', 'playsinline', 'muted', 'autoplay', 'poster', 'data-audio-key', 'data-video-key', 'data-poster-key', 'data-sandbox-src', 'data-sandbox-title', 'data-sandbox-height'],
    FORBID_TAGS: ['iframe', 'object', 'form', 'script', 'style'],
  });
  enhanceMarkdownTables(element);
  if (assetMap) {
    for (const img of element.querySelectorAll<HTMLImageElement>('img.slide-image[data-asset-key]')) {
      const key = img.getAttribute('data-asset-key') || '';
      img.removeAttribute('data-asset-key');
      const dataUrl = assetMap[key];
      if (dataUrl && safeDataImage.test(dataUrl)) img.src = dataUrl;
    }
    for (const aud of element.querySelectorAll<HTMLAudioElement>('audio.slide-audio-el[data-audio-key]')) {
      const key = aud.getAttribute('data-audio-key') || '';
      aud.removeAttribute('data-audio-key');
      const dataUrl = assetMap[key];
      if (dataUrl && safeDataAudio.test(dataUrl)) aud.src = dataUrl;
    }
    for (const vid of element.querySelectorAll<HTMLVideoElement>('video.slide-video-el')) {
      const vKey = vid.getAttribute('data-video-key') || '';
      if (vKey) {
        vid.removeAttribute('data-video-key');
        const vUrl = assetMap[vKey];
        if (vUrl && safeDataVideo.test(vUrl)) vid.src = vUrl;
      }
      const pKey = vid.getAttribute('data-poster-key') || '';
      if (pKey) {
        vid.removeAttribute('data-poster-key');
        const pUrl = assetMap[pKey];
        if (pUrl && safeDataImage.test(pUrl)) vid.poster = pUrl;
      }
    }
    for (const pImg of element.querySelectorAll<HTMLImageElement>('img.slide-video-poster-print[data-poster-key]')) {
      const pKey = pImg.getAttribute('data-poster-key') || '';
      pImg.removeAttribute('data-poster-key');
      const pUrl = assetMap[pKey];
      if (pUrl && safeDataImage.test(pUrl)) pImg.src = pUrl;
    }
  }
  for (const img of element.querySelectorAll<HTMLImageElement>('img.slide-image[data-asset-alt]')) {
    const label = img.getAttribute('data-asset-alt') || 'Unlabelled image';
    img.removeAttribute('data-asset-alt');
    img.addEventListener('error', () => {
      const fallback = document.createElement('span');
      fallback.className = 'asset-fallback';
      fallback.setAttribute('role', 'img');
      fallback.setAttribute('aria-label', label);
      fallback.textContent = `Image unavailable: ${label}`;
      img.replaceWith(fallback);
    }, { once: true });
  }
  return element;
}

function textFallback(target: HTMLElement, label: string, source: string): void {
  target.replaceChildren();
  const caption = document.createElement('p');
  caption.className = 'render-fallback';
  caption.textContent = label;
  const code = document.createElement('pre');
  code.textContent = source;
  target.append(caption, code);
}

let diagramCounter = 0;
let flowCounter = 0;
const mountedCharts = new Map<HTMLElement, () => void>();
let chartCleanup: MutationObserver | undefined;
function cleanCharts(): void {
  for (const [canvas, dispose] of mountedCharts) {
    if (!canvas.isConnected) {
      dispose();
      mountedCharts.delete(canvas);
    }
  }
  if (!mountedCharts.size) chartCleanup?.disconnect();
}

function drawFlowArrows(board: HTMLElement, boardId: number): void {
  const rect = board.getBoundingClientRect();
  let svg = board.querySelector<SVGSVGElement>(':scope > svg.flow-arrows');
  if (!svg) {
    svg = document.createElementNS(svgNamespace, 'svg');
    svg.setAttribute('class', 'flow-arrows');
    svg.setAttribute('aria-hidden', 'true');
    board.append(svg);
  }
  svg.replaceChildren();
  if (rect.width < 4 || rect.height < 4) return;
  svg.setAttribute('viewBox', `0 0 ${rect.width} ${rect.height}`);
  const specs = [...board.querySelectorAll<HTMLElement>('.flow-arrow-spec[data-from][data-to]')];
  if (!specs.length) return;
  const defs = document.createElementNS(svgNamespace, 'defs');
  for (const [kind, color] of [['solid', 'var(--flow-arrow, var(--slide-accent))'], ['dashed', 'var(--slide-muted)']] as const) {
    const marker = document.createElementNS(svgNamespace, 'marker');
    marker.setAttribute('id', `flow-head-${kind}-${boardId}`);
    marker.setAttribute('viewBox', '0 0 8 8');
    marker.setAttribute('refX', '7');
    marker.setAttribute('refY', '4');
    marker.setAttribute('markerWidth', '6');
    marker.setAttribute('markerHeight', '6');
    marker.setAttribute('orient', 'auto');
    const tip = document.createElementNS(svgNamespace, 'path');
    tip.setAttribute('d', 'M 0 1 L 7 4 L 0 7 z');
    tip.setAttribute('fill', color);
    marker.append(tip);
    defs.append(marker);
  }
  svg.append(defs);
  for (const spec of specs) {
    const fromId = spec.dataset.from;
    const toId = spec.dataset.to;
    const style = spec.dataset.style === 'dashed' ? 'dashed' : 'solid';
    if (!fromId || !toId) continue;
    const fromEl = board.querySelector<HTMLElement>(`[data-step-id="${CSS.escape(fromId)}"]`);
    const toEl = board.querySelector<HTMLElement>(`[data-step-id="${CSS.escape(toId)}"]`);
    if (!fromEl || !toEl) continue;
    const a = fromEl.getBoundingClientRect();
    const b = toEl.getBoundingClientRect();
    if (!a.width || !b.width) continue;
    const ax = (x: number) => Math.round((x - rect.left) * 10) / 10;
    const ay = (y: number) => Math.round((y - rect.top) * 10) / 10;
    let x1: number, y1: number, x2: number, y2: number;
    if (b.left >= a.right - 4) {
      x1 = ax(a.right); y1 = ay(a.top + a.height / 2);
      x2 = ax(b.left) - 2; y2 = ay(b.top + b.height / 2);
    } else if (a.left >= b.right - 4) {
      x1 = ax(a.left); y1 = ay(a.top + a.height / 2);
      x2 = ax(b.right) + 2; y2 = ay(b.top + b.height / 2);
    } else if (b.top >= a.bottom - 4) {
      x1 = ax(a.left + a.width / 2); y1 = ay(a.bottom);
      x2 = ax(b.left + b.width / 2); y2 = ay(b.top) - 2;
    } else {
      x1 = ax(a.left + a.width / 2); y1 = ay(a.top);
      x2 = ax(b.left + b.width / 2); y2 = ay(b.bottom) + 2;
    }
    const path = document.createElementNS(svgNamespace, 'path');
    path.setAttribute('d', `M ${x1} ${y1} L ${x2} ${y2}`);
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', style === 'dashed' ? 'var(--slide-muted)' : 'var(--flow-arrow, var(--slide-accent))');
    path.setAttribute('stroke-width', '1.6');
    if (style === 'dashed') path.setAttribute('stroke-dasharray', '4 3');
    else if ((spec.dataset.animate === 'draw' || board.dataset.animate === 'draw') &&
             document.documentElement.dataset.exportStatic !== 'true') {
      const length = Math.max(12, Math.ceil(Math.hypot(x2 - x1, y2 - y1)));
      path.setAttribute('class', 'flow-arrow-draw');
      path.style.setProperty('--arrow-len', String(length));
    }
    path.setAttribute('marker-end', `url(#flow-head-${style}-${boardId})`);
    svg.append(path);
  }
}

function mountFlows(root: HTMLElement): void {
  for (const board of root.querySelectorAll<HTMLElement>('.flow-board')) {
    if (!board.isConnected) continue;
    const id = ++flowCounter;
    drawFlowArrows(board, id);
    if (document.documentElement.dataset.exportStatic === 'true') continue;
    const observer = new ResizeObserver(() => {
      if (board.isConnected) drawFlowArrows(board, id);
    });
    observer.observe(board);
    mountedCharts.set(board, () => observer.disconnect());
    chartCleanup ??= new MutationObserver(cleanCharts);
    chartCleanup.observe(document.body, { childList: true, subtree: true });
  }
}

// Mermaid measures its viewBox in a detached scratch container; re-measure the live SVG so drawn content is never clipped.
// ponytail: fits once at insertion; diagrams inserted while hidden keep Mermaid's viewBox.
function fitViewBox(svg: SVGSVGElement | null): void {
  try {
    const box = svg?.getBBox();
    if (svg && box && box.width > 0 && box.height > 0) {
      const pad = 8;
      svg.setAttribute('viewBox', `${box.x - pad} ${box.y - pad} ${box.width + pad * 2} ${box.height + pad * 2}`);
    }
  } catch { /* Not rendered yet; keep Mermaid's viewBox. */ }
}

const chartAnnotationPalette: Record<string, { fg: string; bg: string; stroke: string }> = {
  red: { fg: '#991b1b', bg: '#fef2f2', stroke: '#dc2626' },
  amber: { fg: '#92400e', bg: '#fffbeb', stroke: '#d97706' },
  green: { fg: '#065f46', bg: '#ecfdf5', stroke: '#059669' },
  blue: { fg: '#1e40af', bg: '#eff6ff', stroke: '#0284c7' },
  teal: { fg: '#0f766e', bg: '#f0fdfa', stroke: '#0d9488' },
  muted: { fg: '#334155', bg: '#f8fafc', stroke: '#94a3b8' },
};

function drawChartAnnotations(
  svg: SVGSVGElement,
  canvas: HTMLElement,
  instance: { convertToPixel: (finder: { gridIndex?: number; xAxisIndex?: number }, value: number | Array<number | string>) => number | number[] },
  chart: ChartData,
  overlayId: number,
): void {
  svg.replaceChildren();
  if (!chart.annotations?.length || ['pie', 'donut', 'funnel', 'radar', 'treemap'].includes(chart.type)) return;
  const w = canvas.clientWidth || 960;
  const h = canvas.clientHeight || 320;
  if (w < 40 || h < 40) return;
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  const defs = document.createElementNS(svgNamespace, 'defs');
  for (const [tone, pal] of Object.entries(chartAnnotationPalette)) {
    const marker = document.createElementNS(svgNamespace, 'marker');
    marker.setAttribute('id', `chart-head-${tone}-${overlayId}`);
    marker.setAttribute('viewBox', '0 0 8 8');
    marker.setAttribute('refX', '7');
    marker.setAttribute('refY', '4');
    marker.setAttribute('markerWidth', '6');
    marker.setAttribute('markerHeight', '6');
    marker.setAttribute('orient', 'auto');
    const tip = document.createElementNS(svgNamespace, 'path');
    tip.setAttribute('d', 'M 0 1 L 7 4 L 0 7 z');
    tip.setAttribute('fill', pal.stroke);
    marker.append(tip);
    defs.append(marker);
  }
  svg.append(defs);

  const catStep = chart.type !== 'scatter' && chart.labels.length > 1
    ? Math.abs(Number(instance.convertToPixel({ xAxisIndex: 0 }, 1)) - Number(instance.convertToPixel({ xAxisIndex: 0 }, 0))) || 60
    : 60;

  type PlacedAnnotation = {
    tone: string;
    pal: { fg: string; bg: string; stroke: string };
    arrow: boolean;
    lines: string[];
    fs: number;
    lh: number;
    bw: number;
    bh: number;
    bx: number;
    by: number;
    tx: number;
    ty: number;
  };
  const placed: PlacedAnnotation[] = [];
  const fs = Math.max(5.5, Math.min(10.5, w * 0.0185));
  const lh = fs * 1.24;

  for (const ann of chart.annotations) {
    const tone = ann.tone && chartAnnotationPalette[ann.tone] ? ann.tone : 'blue';
    const pal = chartAnnotationPalette[tone];
    const xLookup = typeof ann.x === 'string' && chart.type !== 'scatter'
      ? (() => { const idx = chart.labels.indexOf(ann.x); return idx >= 0 ? idx : ann.x; })()
      : ann.x;
    const rawPt = instance.convertToPixel({ gridIndex: 0 }, [xLookup, ann.y]);
    if (!Array.isArray(rawPt) || !Number.isFinite(rawPt[0]) || !Number.isFinite(rawPt[1])) continue;
    let barShift = 0;
    if (chart.type === 'bar' && chart.series.length > 1 && ann.seriesIndex !== undefined) {
      barShift = ((ann.seriesIndex - (chart.series.length - 1) / 2) / chart.series.length) * (catStep * 0.68);
    }
    const tx = rawPt[0] + barShift;
    const ty = rawPt[1];
    const lines = ann.text.split('\n').slice(0, 3);
    const maxChars = Math.max(...lines.map(l => l.length), 4);
    const padX = ann.arrow === false ? 4 : 10;
    const bw = Math.round(maxChars * fs * 0.55 + padX);
    const bh = Math.round(lines.length * lh + (ann.arrow === false ? 2 : 6));
    const dxPx = (ann.dx ?? 0) * (w / 520);
    const dyPx = (ann.dy ?? (ann.arrow === false ? 0 : -38)) * (h / 260);
    const bx = Math.min(w - bw / 2 - 4, Math.max(bw / 2 + 4, tx + dxPx));
    const by = Math.min(h - bh / 2 - 4, Math.max(bh / 2 + 4, ty + dyPx));
    placed.push({ tone, pal, arrow: ann.arrow !== false, lines, fs, lh, bw, bh, bx, by, tx, ty });
  }

  // Pairwise horizontal/vertical anti-overlap pass so callout boxes never collide at any width.
  const boxed = placed.filter(item => item.arrow).sort((a, b) => a.bx - b.bx);
  for (let pass = 0; pass < 4; pass++) {
    for (let i = 0; i < boxed.length - 1; i++) {
      const a = boxed[i];
      const b = boxed[i + 1];
      const vOverlap = (a.bh + b.bh) / 2 + 3 - Math.abs(a.by - b.by);
      const hOverlap = (a.bw + b.bw) / 2 + 6 - (b.bx - a.bx);
      if (vOverlap > 0 && hOverlap > 0) {
        const shift = hOverlap / 2;
        a.bx = Math.max(a.bw / 2 + 4, a.bx - shift);
        b.bx = Math.min(w - b.bw / 2 - 4, a.bx + (a.bw + b.bw) / 2 + 6);
        if ((b.bx - a.bx) < (a.bw + b.bw) / 2 + 4) {
          a.bx = Math.max(a.bw / 2 + 4, b.bx - ((a.bw + b.bw) / 2 + 6));
        }
        if ((b.bx - a.bx) < (a.bw + b.bw) / 2 + 4) {
          b.by = Math.min(h - b.bh / 2 - 4, a.by + (a.bh + b.bh) / 2 + 5);
        }
      }
    }
  }

  const barValuePad = chart.showValues && chart.type === 'bar' ? Math.max(10, fs * 1.35) : 0;

  for (const item of placed) {
    const { tone, pal, arrow, lines, bw, bh, bx, by, tx } = item;
    const tipY = arrow && barValuePad > 0 && by + bh / 2 < item.ty - barValuePad
      ? item.ty - barValuePad
      : item.ty;
    if (arrow) {
      const vx = tx - bx;
      const vy = tipY - by;
      const dist = Math.hypot(vx, vy);
      if (dist > 6) {
        const edgeScale = 1 / Math.max(Math.abs(vx) / (bw / 2), Math.abs(vy) / (bh / 2), 1e-6);
        const sx = bx + vx * Math.min(1, edgeScale);
        const sy = by + vy * Math.min(1, edgeScale);
        const ux = vx / dist;
        const uy = vy / dist;
        const ex = tx - ux * 2;
        const ey = tipY - uy * 2;
        if (Math.hypot(ex - sx, ey - sy) > 3) {
          const line = document.createElementNS(svgNamespace, 'line');
          line.setAttribute('x1', sx.toFixed(1));
          line.setAttribute('y1', sy.toFixed(1));
          line.setAttribute('x2', ex.toFixed(1));
          line.setAttribute('y2', ey.toFixed(1));
          line.setAttribute('stroke', pal.stroke);
          line.setAttribute('stroke-width', '1.5');
          line.setAttribute('marker-end', `url(#chart-head-${tone}-${overlayId})`);
          svg.append(line);
        }
      }
      const box = document.createElementNS(svgNamespace, 'rect');
      box.setAttribute('x', (bx - bw / 2).toFixed(1));
      box.setAttribute('y', (by - bh / 2).toFixed(1));
      box.setAttribute('width', String(bw));
      box.setAttribute('height', String(bh));
      box.setAttribute('rx', '3.5');
      box.setAttribute('fill', pal.bg);
      box.setAttribute('stroke', pal.stroke);
      box.setAttribute('stroke-width', '1.25');
      svg.append(box);
    }
    const label = document.createElementNS(svgNamespace, 'text');
    label.setAttribute('text-anchor', 'middle');
    label.setAttribute('fill', pal.fg);
    label.setAttribute('font-size', item.fs.toFixed(1));
    label.setAttribute('font-weight', '700');
    const firstBaseline = by - ((lines.length - 1) * item.lh) / 2 + item.fs * 0.34;
    lines.forEach((txt, idx) => {
      const tspan = document.createElementNS(svgNamespace, 'tspan');
      tspan.setAttribute('x', bx.toFixed(1));
      tspan.setAttribute('y', (firstBaseline + idx * item.lh).toFixed(1));
      tspan.textContent = txt;
      label.append(tspan);
    });
    svg.append(label);
  }
}

function decodeBase64DataUrlText(dataUrl: string): string | null {
  const match = /^data:(?:text\/csv|application\/json)(?:;charset=[^;,]+)?;base64,([A-Za-z0-9+/=]+)$/i.exec(dataUrl.replace(/\s+/g, ''));
  if (!match) return null;
  const binary = atob(match[1]);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

async function loadLinkedChartText(relPath: string, stage?: Stage): Promise<string> {
  const inlined = stage?.assetMap?.[relPath];
  if (inlined) {
    const decoded = decodeBase64DataUrlText(inlined);
    if (decoded !== null) return decoded;
  }
  if (stage?.assetBase && safeAssetBase.test(stage.assetBase)) {
    const encoded = relPath.split('/').map(encodeURIComponent).join('/');
    const res = await fetch(`${stage.assetBase}/${encoded}`, { cache: 'no-store' });
    if (!res.ok) throw new Error(`Chart data file "assets/${relPath}" could not be loaded (${res.status}).`);
    return res.text();
  }
  throw new Error(`Chart data file "assets/${relPath}" is unavailable.`);
}

async function renderFences(root: HTMLElement, stage?: Stage): Promise<void> {
  const fences = [...root.querySelectorAll<HTMLElement>('.special-fence')];
  for (const fence of fences) {
    if (!fence.isConnected) continue;
    const kind = fence.dataset.kind;
    const source = decodeURIComponent(fence.dataset.source ?? '');
    if (kind === 'mermaid') {
      if (!safeMermaid(source)) {
        textFallback(fence, 'Diagram is outside the supported safe subset.', source);
        continue;
      }
      try {
        const { default: mermaid } = await import('mermaid');
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: 'strict',
          theme: 'neutral',
          htmlLabels: false,
          flowchart: { htmlLabels: false },
          maxTextSize: 4000,
        });
        const { svg } = await mermaid.render(`slides-diagram-${++diagramCounter}`, source);
        if (!fence.isConnected) continue;
        fence.innerHTML = DOMPurify.sanitize(svg, { USE_PROFILES: { svg: true, svgFilters: true }, FORBID_TAGS: ['foreignObject', 'script'] });
        fitViewBox(fence.querySelector('svg'));
        fence.setAttribute('role', 'img');
        fence.setAttribute('aria-label', `Diagram: ${source.slice(0, 250)}`);
      } catch {
        if (fence.isConnected) textFallback(fence, 'Diagram could not be rendered.', source);
      }
    } else if (kind === 'chart') {
      try {
        const parsedSpec = parseChartOrLinkedSpec(source);
        const chart = parsedSpec.kind === 'inline'
          ? parsedSpec.chart
          : resolveLinkedChartData(parsedSpec.linked, await loadLinkedChartText(parsedSpec.linked.srcRel, stage));
        const table = document.createElement('table');
        const accessibleData = document.createElement('div');
        accessibleData.className = 'chart-data';
        accessibleData.append(table);
        const caption = document.createElement('caption');
        caption.textContent = `${chart.type} chart data${chart.unit ? ` (${chart.unit})` : ''}`;
        table.append(caption);
        const { headers, rows } = buildChartAccessibleRows(chart);
        const header = table.createTHead().insertRow();
        for (const heading of headers) {
          const cell = document.createElement('th');
          cell.scope = 'col';
          cell.textContent = heading;
          header.append(cell);
        }
        const body = table.createTBody();
        for (const values of rows) {
          const row = body.insertRow();
          for (const value of values) row.insertCell().textContent = value;
        }
        const canvas = document.createElement('div');
        canvas.className = 'chart-visual';
        canvas.setAttribute('aria-hidden', 'true');
        const annotationSvg = document.createElementNS(svgNamespace, 'svg');
        annotationSvg.setAttribute('class', 'chart-annotations');
        annotationSvg.setAttribute('aria-hidden', 'true');
        const liveReadout = document.createElement('div');
        liveReadout.className = 'sr-only chart-live';
        liveReadout.setAttribute('aria-live', 'polite');
        const totalPoints = chartPointCount(chart);
        if (totalPoints > 0 && !fence.closest('[aria-hidden="true"]')) {
          fence.tabIndex = 0;
          fence.setAttribute('role', 'group');
          fence.setAttribute(
            'aria-label',
            `${chart.type} chart (${totalPoints} data point${totalPoints === 1 ? '' : 's'}) — press Left or Right arrow to inspect values`,
          );
        }
        fence.replaceChildren(canvas, annotationSvg, accessibleData, liveReadout);
        const staticExport = document.documentElement.dataset.exportStatic === 'true';
        const isDarkStage = fence.closest<HTMLElement>('.stage')?.dataset.colorScheme === 'dark';
        const chartColors = resolveChartThemeColors(isDarkStage);
        const [
          echarts,
          { BarChart, BoxplotChart, FunnelChart, HeatmapChart, LineChart, PieChart, RadarChart, ScatterChart, TreemapChart },
          { GridComponent, LegendComponent, MarkAreaComponent, MarkLineComponent, RadarComponent, TooltipComponent, VisualMapContinuousComponent },
          { CanvasRenderer, SVGRenderer },
        ] = await Promise.all([
          import('echarts/core'),
          import('echarts/charts'),
          import('echarts/components'),
          import('echarts/renderers'),
        ]);
        echarts.use([
          BarChart, BoxplotChart, FunnelChart, HeatmapChart, LineChart, PieChart, RadarChart, ScatterChart, TreemapChart,
          GridComponent, LegendComponent, MarkAreaComponent, MarkLineComponent, RadarComponent, TooltipComponent, VisualMapContinuousComponent,
          CanvasRenderer, SVGRenderer,
        ]);
        if (!fence.isConnected) continue;
        const overlayId = ++diagramCounter;
        const instance = echarts.init(
          canvas,
          undefined,
          staticExport ? { renderer: 'svg', width: canvas.clientWidth || 960, height: canvas.clientHeight || 320 } : { renderer: 'canvas' },
        );
        try {
          const animate = !staticExport && !matchMedia('(prefers-reduced-motion: reduce)').matches;
          instance.setOption(buildEChartsOption(chart, chartColors, canvas.clientWidth || 520, animate));
          drawChartAnnotations(annotationSvg, canvas, instance, chart, overlayId);
          if (totalPoints > 0 && fence.tabIndex === 0) {
            let focusedPoint = -1;
            const inspectPoint = (nextIdx: number): void => {
              focusedPoint = (nextIdx + totalPoints) % totalPoints;
              liveReadout.textContent = formatChartPointAnnouncement(chart, focusedPoint);
              try { instance.dispatchAction({ type: 'showTip', seriesIndex: 0, dataIndex: focusedPoint }); } catch { /* ignore */ }
            };
            fence.addEventListener('focus', () => { if (focusedPoint < 0) inspectPoint(0); });
            fence.addEventListener('blur', () => {
              try { instance.dispatchAction({ type: 'hideTip' }); } catch { /* ignore */ }
            });
            fence.addEventListener('keydown', ev => {
              if (ev.key === 'ArrowRight' || ev.key === 'ArrowDown') {
                ev.preventDefault();
                ev.stopPropagation();
                inspectPoint(focusedPoint < 0 ? 0 : focusedPoint + 1);
              } else if (ev.key === 'ArrowLeft' || ev.key === 'ArrowUp') {
                ev.preventDefault();
                ev.stopPropagation();
                inspectPoint(focusedPoint <= 0 ? totalPoints - 1 : focusedPoint - 1);
              } else if (ev.key === 'Home') {
                ev.preventDefault();
                ev.stopPropagation();
                inspectPoint(0);
              } else if (ev.key === 'End') {
                ev.preventDefault();
                ev.stopPropagation();
                inspectPoint(totalPoints - 1);
              }
            });
          }
        } catch (error) {
          instance.dispose();
          throw error;
        }
        const observer = new ResizeObserver(() => {
          if (canvas.isConnected) {
            instance.resize();
            drawChartAnnotations(annotationSvg, canvas, instance, chart, overlayId);
          }
        });
        observer.observe(canvas);
        mountedCharts.set(canvas, () => { observer.disconnect(); instance.dispose(); });
        chartCleanup ??= new MutationObserver(cleanCharts);
        chartCleanup.observe(document.body, { childList: true, subtree: true });
      } catch (error) {
        if (fence.isConnected) textFallback(fence, `Chart could not be rendered: ${error instanceof Error ? error.message : 'invalid data'}`, source);
      }
    }
  }
}

export const themePresets: Record<string, Record<string, string>> = Object.fromEntries(
  Object.entries(builtInThemePresets).map(([name, palette]) => [name, { ...palette }]),
);

function resolveFontAssetUrl(relPath: string, stage: Stage): string | null {
  const inlined = stage.assetMap?.[relPath];
  if (inlined && safeDataFont.test(inlined)) return inlined;
  if (stage.assetBase && safeAssetBase.test(stage.assetBase)) {
    return `${stage.assetBase}/${relPath.split('/').map(encodeURIComponent).join('/')}`;
  }
  return null;
}

function syncDynamicFontStyle(stage: Stage): void {
  if (typeof document === 'undefined' || !document.head) return;
  const css = buildMasterFontFaceCss(stage.master, rel => resolveFontAssetUrl(rel, stage));
  let styleEl = document.getElementById('slides-dynamic-fonts') as HTMLStyleElement | null;
  if (!css) {
    styleEl?.remove();
    return;
  }
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = 'slides-dynamic-fonts';
    document.head.append(styleEl);
  }
  if (styleEl.textContent !== css) {
    styleEl.textContent = css;
  }
}

function resolveBackgroundAssetUrl(raw: string, stage: Stage): string | null {
  if (raw === sampleImageReference) {
    const inlined = stage.assetMap?.[sampleImageReference];
    return inlined && safeDataImage.test(inlined) ? inlined : sampleImageUrl;
  }
  const rel = parseAssetReference(raw);
  if (!rel) return null;
  const inlined = stage.assetMap?.[rel];
  if (inlined && safeDataImage.test(inlined)) return inlined;
  if (stage.assetBase && safeAssetBase.test(stage.assetBase)) {
    return `${stage.assetBase}/${rel.split('/').map(encodeURIComponent).join('/')}`;
  }
  return null;
}

function setAppearance(host: HTMLElement, stage: Stage, slide?: Slide): void {
  const slidePreset = slide?.theme ? themePresets[slide.theme] : undefined;
  const effectiveTheme = slidePreset && slide?.theme ? slide.theme : (themePresets[stage.theme] ? stage.theme : 'signal');
  const preset = slidePreset || themePresets[stage.theme] || themePresets.signal;
  if (slidePreset && slide?.theme) host.dataset.slideTheme = slide.theme;
  else delete host.dataset.slideTheme;
  host.dataset.colorScheme = isDarkTheme(effectiveTheme) ? 'dark' : 'light';
  const rawBg = slide?.background ?? (typeof stage.master?.background === 'string' ? stage.master.background : 'solid');
  const effectiveBg = backgroundStyles.includes(rawBg as BackgroundStyle) ? rawBg : 'solid';
  if (effectiveBg !== 'solid') host.dataset.background = effectiveBg;
  else delete host.dataset.background;
  const effectiveTransition = resolveTransition(slide?.transition, stage.master?.transition);
  if (effectiveTransition !== 'none') host.dataset.transition = effectiveTransition;
  else delete host.dataset.transition;
  if (stage.master?.backdrop === 'drift') host.dataset.backdrop = 'drift';
  else delete host.dataset.backdrop;
  const rawBgImage = slide?.backgroundImage === 'none'
    ? undefined
    : (slide?.backgroundImage ?? (typeof stage.master?.backgroundImage === 'string' ? stage.master.backgroundImage : undefined));
  const resolvedBgUrl = rawBgImage ? resolveBackgroundAssetUrl(rawBgImage, stage) : null;
  if (resolvedBgUrl) {
    const rawScrim = slide?.backgroundScrim ?? stage.master?.backgroundScrim;
    const scrim = typeof rawScrim === 'number' && Number.isFinite(rawScrim) && rawScrim >= 0 && rawScrim <= 0.9 ? rawScrim : 0.45;
    host.dataset.hasBgImage = 'true';
    host.style.setProperty('--slide-bg-image', `url("${resolvedBgUrl.replace(/"/g, '%22')}")`);
    host.style.setProperty('--slide-bg-scrim', String(scrim));
  } else {
    delete host.dataset.hasBgImage;
    host.style.removeProperty('--slide-bg-image');
    host.style.removeProperty('--slide-bg-scrim');
  }
  const ratioSpec = resolveAspectRatio(stage.master?.aspectRatio);
  host.style.setProperty('--slide-aspect', ratioSpec.cssRatio);
  if (host.parentElement?.classList.contains('stage-frame')) {
    host.parentElement.style.setProperty('--slide-aspect', ratioSpec.cssRatio);
  }
  const audienceCol = host.closest<HTMLElement>('.audience-column');
  if (audienceCol) audienceCol.style.setProperty('--slide-ratio', String(ratioSpec.numericRatio));
  host.style.backgroundColor = 'var(--slide-surface)';
  host.style.color = 'var(--slide-text)';
  for (const key of ['surface', 'text', 'accent', 'muted'] as const) {
    const value = slidePreset ? undefined : stage.master?.[key];
    host.style.setProperty(`--slide-${key}`, typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value : preset[key]);
  }
  syncDynamicFontStyle(stage);
  for (const role of fontRoles) {
    const key = `${role}Font` as const;
    const family = effectiveRoleFontFamily(stage.master, role);
    const fallback = role === 'code' ? defaultMonoFontStack : defaultSansFontStack;
    host.style.setProperty(`--${key}`, family
      ? family === 'system-ui' ? defaultSansFontStack
        : family === 'ui-monospace' ? defaultMonoFontStack
        : `${JSON.stringify(family)}, ${fallback}`
      : fallback);
  }
  const size = (key: string, baseline: number): number => {
    const value = stage.master?.[key];
    return typeof value === 'number' && Number.isFinite(value) && value >= 12 && value <= 120
      ? value / baseline : 1;
  };
  const bodyScale = size('bodySize', 32);
  host.style.setProperty('--bodySize-scale', String(bodyScale));
  host.style.setProperty('--headingSize-scale', String(size('headingSize', 80) / bodyScale));
  host.style.setProperty('--codeSize-scale', String(size('codeSize', 32) / bodyScale));
  const effectiveDir = resolveTextDirection(slide?.dir, stage.master?.dir);
  host.dir = effectiveDir;
  const defaultHeadingAlign = effectiveDir === 'ltr' ? 'left' : 'start';
  host.style.setProperty('--heading-align', ['left', 'center', 'right'].includes(String(stage.master?.headingPlacement))
    ? String(stage.master.headingPlacement) : defaultHeadingAlign);
  const lineHeight = parseTypographySpacing('lineHeight', slide?.lineHeight ?? stage.master?.lineHeight);
  if (lineHeight !== null) host.style.setProperty('--slide-line-height', String(lineHeight));
  else host.style.removeProperty('--slide-line-height');
  const letterSpacing = parseTypographySpacing('letterSpacing', slide?.letterSpacing ?? stage.master?.letterSpacing);
  if (letterSpacing !== null) host.style.setProperty('--slide-letter-spacing', `${letterSpacing}em`);
  else host.style.removeProperty('--slide-letter-spacing');
  const paragraphGap = parseTypographySpacing('paragraphGap', slide?.paragraphGap ?? stage.master?.paragraphGap);
  if (paragraphGap !== null) {
    host.dataset.hasParagraphGap = 'true';
    host.style.setProperty('--slide-paragraph-gap', `${paragraphGap}em`);
  } else {
    delete host.dataset.hasParagraphGap;
    host.style.removeProperty('--slide-paragraph-gap');
  }
  for (const direction of ['Top', 'Right', 'Bottom', 'Left']) {
    for (const kind of ['margin', 'padding'] as const) {
      const value = stage.master?.[`${kind}${direction}`];
      host.style.setProperty(`--slide-${kind}-${direction.toLowerCase()}`,
        `${typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 20 ? value : kind === 'margin' ? 5 : 0}%`);
    }
  }
}

function decorateSlideHeader(container: HTMLElement, slide: Slide): void {
  let heading = container.querySelector<HTMLElement>(':scope > :is(h1, h2, h3):first-child');
  if (slide.hideTitle && heading) {
    heading.remove();
    heading = null;
  }
  if (slide.eyebrow) {
    const eyebrow = document.createElement('div');
    eyebrow.className = 'slide-eyebrow';
    eyebrow.textContent = slide.eyebrow;
    container.prepend(eyebrow);
  }
  if (slide.subtitle) {
    const subtitle = document.createElement('div');
    subtitle.className = 'slide-subtitle';
    subtitle.textContent = slide.subtitle;
    const anchor = heading ?? container.querySelector(':scope > .slide-eyebrow');
    if (anchor) anchor.after(subtitle);
    else container.prepend(subtitle);
  }
}

async function mountSlideZooms(host: HTMLElement, stage: Stage, currentSlideId: string, zoomDepth: number): Promise<void> {
  const placeholders = [...host.querySelectorAll<HTMLElement>('.slide-zoom-placeholder')];
  if (!placeholders.length) return;
  for (const placeholder of placeholders) {
    const kind = placeholder.dataset.zoomKind === 'section' ? 'section' : 'slide';
    const target = placeholder.dataset.zoomTarget ?? '';
    const customTitle = placeholder.dataset.zoomTitle ?? '';
    const tone = placeholder.dataset.tone ?? '';
    const targetSlide = resolveZoomTargetSlide(stage.slides, kind, target);
    if (!targetSlide || targetSlide.id === currentSlideId || zoomDepth > 0) {
      const fallback = document.createElement('span');
      fallback.className = 'asset-fallback';
      fallback.textContent = targetSlide?.id === currentSlideId
        ? `Zoom card cannot target current slide (${target})`
        : zoomDepth > 0
          ? (customTitle || targetSlide?.title || target)
          : `Unknown zoom target: ${target}`;
      placeholder.replaceWith(fallback);
      continue;
    }
    const card = document.createElement('a');
    card.className = 'slide-zoom-card slide-jump-link';
    card.href = `#${targetSlide.id}`;
    card.dataset.slideJump = targetSlide.id;
    if (tone) card.dataset.tone = tone;
    const head = document.createElement('span');
    head.className = 'slide-zoom-head';
    if (kind === 'section' || targetSlide.section) {
      const badge = document.createElement('span');
      badge.className = 'slide-zoom-section';
      badge.textContent = kind === 'section' ? target : (targetSlide.section ?? '');
      head.append(badge);
    }
    const label = document.createElement('strong');
    label.className = 'slide-zoom-title';
    label.textContent = customTitle || targetSlide.title || targetSlide.body.match(/^#{1,3}\s+(.+)$/m)?.[1] || targetSlide.id;
    head.append(label);
    const previewWrap = document.createElement('span');
    previewWrap.className = 'slide-zoom-preview';
    const miniStage = document.createElement('div');
    miniStage.className = 'stage slide-zoom-mini-stage';
    miniStage.setAttribute('aria-hidden', 'true');
    miniStage.inert = true;
    previewWrap.append(miniStage);
    card.append(head, previewWrap);
    placeholder.replaceWith(card);
    await renderStage(miniStage, stage, targetSlide, targetSlide.reveals.length, zoomDepth + 1);
  }
}

const deviceGrantedIslands = new Set<string>();

function decodeBase64Utf8(b64: string): string {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder('utf-8').decode(bytes);
}

function mountSandboxIslands(host: HTMLElement, stage: Stage, zoomDepth: number): void {
  const placeholders = [...host.querySelectorAll<HTMLElement>('.slide-sandbox-placeholder')];
  if (!placeholders.length) return;
  const isExportStatic = typeof document !== 'undefined' && document.documentElement.dataset.exportStatic === 'true';

  for (const placeholder of placeholders) {
    const rel = placeholder.dataset.sandboxSrc ?? '';
    const title = placeholder.dataset.sandboxTitle || rel || 'Interactive island';
    const rawH = Number(placeholder.dataset.sandboxHeight);
    const heightPx = Number.isFinite(rawH) && rawH >= 100 && rawH <= 720 ? Math.round(rawH) : 240;

    if (!parseIslandAssetReference(`assets/${rel}`)) {
      const fb = document.createElement('span');
      fb.className = 'asset-fallback';
      fb.textContent = `Sandbox island unavailable: ${title}`;
      placeholder.replaceWith(fb);
      continue;
    }

    if (zoomDepth > 0) {
      const mini = document.createElement('span');
      mini.className = 'asset-fallback';
      mini.textContent = `Interactive island: ${title}`;
      placeholder.replaceWith(mini);
      continue;
    }

    const mappedDataUrl = stage.assetMap?.[rel];
    const htmlB64 = mappedDataUrl ? safeDataHtml.exec(mappedDataUrl)?.[1] ?? '' : '';
    const assetHref = !htmlB64 && stage.assetBase && safeAssetBase.test(stage.assetBase)
      ? `${stage.assetBase}/${rel.split('/').map(encodeURIComponent).join('/')}`
      : '';

    if (!htmlB64 && !assetHref) {
      const fb = document.createElement('span');
      fb.className = 'asset-fallback';
      fb.textContent = `Sandbox island unavailable: ${title}`;
      placeholder.replaceWith(fb);
      continue;
    }

    const card = document.createElement('div');
    card.className = 'slide-sandbox-card';
    card.style.setProperty('--sandbox-height', `${heightPx}px`);
    if (htmlB64) {
      card.dataset.sandboxDocB64 = htmlB64;
    }
    card.dataset.sandboxTitle = title;

    const bar = document.createElement('div');
    bar.className = 'slide-sandbox-bar';
    const strong = document.createElement('strong');
    strong.className = 'slide-sandbox-title';
    strong.textContent = title;
    const badge = document.createElement('span');
    badge.className = 'slide-sandbox-badge';
    badge.textContent = 'Sandboxed JS · No network';
    const toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.className = 'slide-sandbox-toggle';
    bar.append(strong, badge, toggleBtn);

    const body = document.createElement('div');
    body.className = 'slide-sandbox-body';

    const grantKey = `${stage.assetBase ?? 'offline'}:${rel}`;

    const renderGate = (errorText = ''): void => {
      card.dataset.sandboxActive = 'false';
      toggleBtn.textContent = 'Run island';
      toggleBtn.setAttribute('aria-pressed', 'false');
      body.replaceChildren();
      const prompt = document.createElement('div');
      prompt.className = 'slide-sandbox-prompt';
      const note = document.createElement('p');
      note.textContent = errorText || 'Device-local permission required to run this interactive island in an isolated sandbox.';
      const runBtn = document.createElement('button');
      runBtn.type = 'button';
      runBtn.className = 'slide-sandbox-allow';
      runBtn.textContent = 'Run interactive island';
      runBtn.addEventListener('click', ev => {
        ev.stopPropagation();
        deviceGrantedIslands.add(grantKey);
        void renderRunning();
      });
      prompt.append(note, runBtn);
      body.append(prompt);
    };

    const renderRunning = async (): Promise<void> => {
      card.dataset.sandboxActive = 'true';
      toggleBtn.textContent = 'Stop island';
      toggleBtn.setAttribute('aria-pressed', 'true');
      body.replaceChildren();
      try {
        let srcdocHtml = '';
        if (htmlB64) {
          srcdocHtml = decodeBase64Utf8(htmlB64);
        } else {
          const res = await fetch(assetHref, { credentials: 'same-origin' });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          srcdocHtml = await res.text();
        }
        if (card.dataset.sandboxActive !== 'true') return;
        const iframe = document.createElement('iframe');
        iframe.className = 'slide-sandbox-frame';
        iframe.setAttribute('sandbox', 'allow-scripts');
        iframe.setAttribute('referrerpolicy', 'no-referrer');
        iframe.title = title;
        iframe.srcdoc = srcdocHtml;
        body.replaceChildren(iframe);
      } catch (err) {
        deviceGrantedIslands.delete(grantKey);
        renderGate(`Could not load island (${err instanceof Error ? err.message : 'error'}).`);
      }
    };

    toggleBtn.addEventListener('click', ev => {
      ev.stopPropagation();
      if (card.dataset.sandboxActive === 'true') {
        deviceGrantedIslands.delete(grantKey);
        renderGate();
      } else {
        deviceGrantedIslands.add(grantKey);
        void renderRunning();
      }
    });

    card.append(bar, body);
    placeholder.replaceWith(card);

    if (!isExportStatic && deviceGrantedIslands.has(grantKey)) {
      void renderRunning();
    } else {
      renderGate();
    }
  }
}

export async function renderStage(host: HTMLElement, stage: Stage, slide: Slide | undefined, step: number, zoomDepth = 0): Promise<void> {
  host.replaceChildren();
  setAppearance(host, stage, slide);
  if (!slide) {
    host.textContent = 'Waiting for a slide…';
    return;
  }
  host.dataset.layout = slide.layout;
  if (slide.hideTitle) host.dataset.hideTitle = 'true';
  else delete host.dataset.hideTitle;
  if (slide.eyebrow) host.dataset.hasEyebrow = 'true';
  else delete host.dataset.hasEyebrow;
  if (slide.accentBar) host.dataset.accentBar = slide.accentBar;
  else delete host.dataset.accentBar;
  if (slide.layout !== 'blank') {
    const content = document.createElement('div');
    content.className = 'slide-content';
    if (slide.layout === 'title-image-left' || slide.layout === 'title-image-right') {
      const text = markdown(slide.body, stage.assetBase, stage.assetMap);
      decorateSlideHeader(text, slide);
      text.classList.add('slide-cover-text');
      const image = markdown(slide.slots?.image || '', stage.assetBase, stage.assetMap);
      image.classList.add('slide-cover-image');
      image.setAttribute('aria-label', 'Cover image');
      content.append(text, image);
    } else {
      const body = markdown(slide.body, stage.assetBase, stage.assetMap);
      decorateSlideHeader(body, slide);
      if (slide.layout === 'image-full') body.classList.add('slide-full-image');
      content.append(body);
    }
    const names = slide.layout === 'three-columns' ? ['left', 'center', 'right']
      : slide.layout === 'two-columns' ? ['left', 'right'] : slide.layout === 'picture-text' ? ['image', 'text'] : [];
    if (names.length) {
      const columns = document.createElement('div');
      columns.className = 'slide-columns';
      for (const name of names) {
        const column = markdown(slide.slots?.[name] || '', stage.assetBase, stage.assetMap);
        column.classList.add('slide-column');
        column.setAttribute('aria-label', `${name} column`);
        columns.append(column);
      }
      content.append(columns);
    }
    for (const [index, reveal] of (slide.reveals || []).entries()) {
      if (index >= step) break;
      const element = markdown(reveal, stage.assetBase, stage.assetMap);
      element.classList.add('slide-reveal');
      const stepNum = index + 1;
      const effect = slide.revealEffects?.[stepNum];
      if (effect && effect !== 'none') element.dataset.revealEffect = effect;
      if (stepNum === step) element.dataset.revealCurrent = 'true';
      content.append(element);
    }
    host.append(content);
  }
  const master = stage.master || {};
  const assigned = metadataPositions.map(position => slide.metadata?.[`metadata${position}`] ?? master[`metadata${position}`]);
  for (const position of metadataPositions) {
    const configured = slide.metadata?.[`metadata${position}`] ?? master[`metadata${position}`];
    const kind = configured === undefined
      ? position === 'BottomLeft' && master.footer && !assigned.includes('footer') ? 'footer'
        : position === 'BottomRight' && master.footerNumber === true && !assigned.includes('slideNumber') ? 'slideNumber' : 'none'
      : configured;
    const value = kind === 'slideNumber' ? `${slide.index + 1} / ${stage.total ?? stage.slides.length}`
      : kind === 'deckTitle' ? stage.title
      : kind === 'slideTitle' ? slide.title || slide.body.match(/^#{1,3}\s+(.+)$/m)?.[1] || slide.id
      : kind === 'footer' || kind === 'logo' ? master[kind] : '';
    if (typeof value !== 'string' || !value) continue;
    const element = document.createElement('span');
    element.className = 'slide-meta';
    element.dataset.position = position;
    element.setAttribute('role', 'note');
    element.setAttribute('aria-label', metadataAriaLabel(String(kind)));
    element.textContent = value;
    host.append(element);
  }
  await renderFences(host, stage);
  await mountSlideZooms(host, stage, slide.id, zoomDepth);
  mountSandboxIslands(host, stage, zoomDepth);
  mountFlows(host);
}

const svgNamespace = 'http://www.w3.org/2000/svg';
export function renderInk(host: SVGSVGElement, strokes: Stroke[], slideId: string, step: number, aspectRatio?: unknown): void {
  const ratioSpec = resolveAspectRatio(aspectRatio);
  host.setAttribute('viewBox', `0 0 1000 ${ratioSpec.viewBoxHeight}`);
  host.replaceChildren();
  for (const stroke of strokes || []) {
    if (stroke.slideId && stroke.slideId !== slideId || (stroke.step ?? 0) > step) continue;
    const color = stroke.color || '#e11d48';
    if (!/^#[0-9a-f]{6}$/i.test(color)) continue;
    const width = Math.min(30, Math.max(1, Number(stroke.width) || 5));
    const points = stroke.points;
    const path = Array.isArray(points) && points.length > 1 && points.length <= 2000 &&
      points.every(point => Number.isFinite(point.x) && Number.isFinite(point.y) &&
        point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1)
      ? points.map((point, index) => `${index ? 'L' : 'M'} ${point.x * 1000} ${point.y * ratioSpec.viewBoxHeight}`).join(' ')
      : typeof stroke.d === 'string' && /^[\d\s.,MLCQSTAZmlcqstaz+-]+$/.test(stroke.d) && stroke.d.length <= 20000
        ? stroke.d : '';
    if (!path) continue;
    const element = document.createElementNS(svgNamespace, 'path');
    element.setAttribute('d', path);
    element.setAttribute('fill', 'none');
    element.setAttribute('stroke', color);
    element.setAttribute('stroke-width', String(width));
    element.setAttribute('stroke-linecap', 'round');
    element.setAttribute('stroke-linejoin', 'round');
    if (stroke.tool === 'highlighter') element.setAttribute('opacity', '0.38');
    host.append(element);
  }
}

export function overlayMode(mode: unknown): 'normal' | 'canvas' | 'blackout' {
  if (mode === 'canvas' || mode === 'blank') return 'canvas';
  if (mode === 'blackout') return 'blackout';
  if (mode && typeof mode === 'object' && 'mode' in mode) return overlayMode(mode.mode);
  return 'normal';
}
