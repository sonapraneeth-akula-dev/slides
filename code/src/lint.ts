import { readFile, stat } from 'node:fs/promises';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { compileDeck, type Compilation } from './deck';
import { parseChartOrLinkedSpec, safeMermaid } from './fence-validation';
import { isValidIconName } from './icons';
import { hasSymlink, libraryRoot } from './library';
import { parseAssetReference, parseAudioAssetReference, parseFontAssetReference, parseIslandAssetReference, parseVideoAssetReference, sampleImageReference } from './sample-image-reference';
import { parseSlideLink } from './slide-link';
import { extractZoomDirectives, resolveZoomTargetSlide } from './slide-zoom';
import { parseTableFence } from './table-fence';

export interface LintDiagnostic {
  line: number;
  column: number;
  severity: 'error' | 'warning';
  code: string;
  message: string;
  slideId?: string;
  permissionBlocked?: boolean;
  sourceSpan: { start: number; end: number };
}

export interface LintResult {
  compilation: Compilation;
  diagnostics: LintDiagnostic[];
}

function spanForLine(lines: string[], rawLine: number, column = 1): { start: number; end: number } {
  const safeLine = Math.min(Math.max(rawLine, 1), Math.max(1, lines.length));
  const start = lines.slice(0, safeLine - 1).reduce((total, text) => total + text.length + 1, 0) + Math.max(0, column - 1);
  return { start, end: start + (lines[safeLine - 1]?.length ?? 0) };
}

function slideRanges(lines: string[]): Array<{ id: string; startLine: number; endLine: number }> {
  const ranges: Array<{ id: string; startLine: number; endLine: number }> = [];
  let fence: string | undefined;
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    const fenceMatch = /^(`{3,}|~{3,})/.exec(trimmed);
    if (fenceMatch) {
      if (!fence) fence = fenceMatch[1];
      else if (trimmed.startsWith(fence[0].repeat(fence.length))) fence = undefined;
      continue;
    }
    if (fence || !trimmed.startsWith('::slide{')) continue;
    const id = /\bid="([A-Za-z][\w-]*)"/.exec(trimmed)?.[1];
    if (!id) continue;
    if (ranges.length) ranges[ranges.length - 1].endLine = i;
    ranges.push({ id, startLine: i + 1, endLine: lines.length });
  }
  return ranges;
}

export async function lintDeck(
  source: string,
  options?: {
    filenameTitle?: string;
    checkAsset?: (relPath: string) => Promise<'ok' | 'missing' | 'symlink'>;
  },
): Promise<LintResult> {
  const compilation = compileDeck(source, options?.filenameTitle);
  const lines = source.split(/\r?\n/);
  const ranges = slideRanges(lines);
  const ownerSlide = (line: number) => ranges.find(range => line >= range.startLine && line <= range.endLine)?.id;

  const diagnostics: LintDiagnostic[] = compilation.diagnostics.map(diag => ({
    line: diag.line,
    column: diag.column,
    severity: 'error',
    code: 'SYNTAX_ERROR',
    message: diag.message,
    slideId: ownerSlide(diag.line),
    sourceSpan: spanForLine(lines, diag.line, diag.column),
  }));

  if (!compilation.deck) return { compilation, diagnostics };

  if (options?.checkAsset && typeof compilation.deck.master.backgroundImage === 'string' &&
      compilation.deck.master.backgroundImage !== sampleImageReference) {
    const masterRel = parseAssetReference(compilation.deck.master.backgroundImage);
    if (masterRel) {
      const state = await options.checkAsset(masterRel);
      if (state !== 'ok') {
        diagnostics.push({
          line: 2,
          column: 1,
          severity: 'warning',
          code: state === 'symlink' ? 'ASSET_SYMLINK' : 'ASSET_MISSING',
          message: state === 'symlink'
            ? `Master background image "assets/${masterRel}" is a symlink and will not be served`
            : `Master background image "assets/${masterRel}" was not found`,
          ...(state === 'symlink' ? { permissionBlocked: true } : {}),
          sourceSpan: spanForLine(lines, 2),
        });
      }
    }
  }

  if (options?.checkAsset) {
    for (const fontKey of ['headingFontFile', 'bodyFontFile', 'codeFontFile'] as const) {
      const rawFont = compilation.deck.master[fontKey];
      if (typeof rawFont !== 'string') continue;
      const fontRel = parseFontAssetReference(rawFont);
      if (!fontRel) continue;
      const state = await options.checkAsset(fontRel);
      if (state !== 'ok') {
        diagnostics.push({
          line: 2,
          column: 1,
          severity: 'warning',
          code: state === 'symlink' ? 'ASSET_SYMLINK' : 'ASSET_MISSING',
          message: state === 'symlink'
            ? `Master font asset "assets/${fontRel}" is a symlink and will not be served`
            : `Master font asset "assets/${fontRel}" was not found`,
          ...(state === 'symlink' ? { permissionBlocked: true } : {}),
          sourceSpan: spanForLine(lines, 2),
        });
      }
    }
  }

  const imagePattern = /!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
  const linkPattern = /(?<!!)\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
  const knownSlideIds = new Set(compilation.deck.slides.map(item => item.id));

  for (const slide of compilation.deck.slides) {
    const directiveLine = ranges.find(range => range.id === slide.id)?.startLine ?? slide.items[0]?.line ?? 1;
    if (options?.checkAsset && slide.backgroundImage && slide.backgroundImage !== 'none' && slide.backgroundImage !== sampleImageReference) {
      const bgRel = parseAssetReference(slide.backgroundImage);
      if (bgRel) {
        const bgState = await options.checkAsset(bgRel);
        if (bgState !== 'ok') {
          diagnostics.push({
            line: directiveLine,
            column: 1,
            severity: 'warning',
            code: bgState === 'symlink' ? 'ASSET_SYMLINK' : 'ASSET_MISSING',
            message: bgState === 'symlink'
              ? `Slide background image "assets/${bgRel}" is a symlink and will not be served`
              : `Slide background image "assets/${bgRel}" was not found`,
            slideId: slide.id,
            ...(bgState === 'symlink' ? { permissionBlocked: true } : {}),
            sourceSpan: spanForLine(lines, directiveLine),
          });
        }
      }
    }
    const firstNonEmpty = slide.items.findIndex(item => item.text.trim().length > 0);
    const visibleItems = slide.hideTitle
      ? slide.items.filter((item, idx) => !(idx === firstNonEmpty && !item.slot && item.step === 0 && /^#{1,3}\s+/.test(item.text.trim())))
      : slide.items;
    const hasContent = visibleItems.some(item => item.text.trim().length > 0) || Boolean(slide.backgroundImage && slide.backgroundImage !== 'none');
    if (slide.layout !== 'blank' && !hasContent) {
      diagnostics.push({
        line: directiveLine,
        column: 1,
        severity: 'warning',
        code: 'EMPTY_SLIDE',
        message: `Slide "${slide.id}" has no visible content`,
        slideId: slide.id,
        sourceSpan: spanForLine(lines, directiveLine),
      });
      continue;
    }

    let fenceMarker: string | undefined;
    let fenceLang = '';
    let fenceInfo = '';
    let fenceStartLine = directiveLine;
    let fenceBody: string[] = [];
    let flowDepth = 0;
    let panelsDepth = 0;
    let structuredDepth = 0;
    let flowStepIds = new Set<string>();
    let flowArrows: Array<{ from: string; to: string; line: number }> = [];
    let proseLines = 0;
    let proseChars = 0;

    for (const item of slide.items) {
      const trimmed = item.text.trim();
      const fenceMatch = /^(`{3,}|~{3,})(.*)$/.exec(trimmed);
      if (fenceMatch) {
        if (!fenceMarker) {
          fenceMarker = fenceMatch[1];
          fenceInfo = fenceMatch[2].trim();
          fenceLang = /^[^\s{]*/.exec(fenceInfo)?.[0].toLowerCase() ?? '';
          fenceStartLine = item.line;
          fenceBody = [];
        } else if (trimmed.startsWith(fenceMarker[0].repeat(fenceMarker.length))) {
          const content = fenceBody.join('\n');
          if (fenceLang === 'chart') {
            try {
              const parsedSpec = parseChartOrLinkedSpec(content);
              if (parsedSpec.kind === 'linked' && options?.checkAsset) {
                const state = await options.checkAsset(parsedSpec.linked.srcRel);
                if (state !== 'ok') {
                  diagnostics.push({
                    line: fenceStartLine,
                    column: 1,
                    severity: 'warning',
                    code: state === 'symlink' ? 'ASSET_SYMLINK' : 'ASSET_MISSING',
                    message: state === 'symlink'
                      ? `Chart data asset "assets/${parsedSpec.linked.srcRel}" is a symlink and will not be served`
                      : `Chart data asset "assets/${parsedSpec.linked.srcRel}" was not found`,
                    slideId: slide.id,
                    ...(state === 'symlink' ? { permissionBlocked: true } : {}),
                    sourceSpan: spanForLine(lines, fenceStartLine),
                  });
                }
              }
            } catch (error) {
              diagnostics.push({
                line: fenceStartLine,
                column: 1,
                severity: 'error',
                code: 'CHART_INVALID',
                message: error instanceof Error ? error.message : 'Invalid chart block',
                slideId: slide.id,
                sourceSpan: spanForLine(lines, fenceStartLine),
              });
            }
          } else if (fenceLang === 'table') {
            try { parseTableFence(content, fenceInfo); }
            catch (error) {
              diagnostics.push({
                line: fenceStartLine,
                column: 1,
                severity: 'error',
                code: 'TABLE_INVALID',
                message: error instanceof Error ? error.message : 'Invalid table block',
                slideId: slide.id,
                sourceSpan: spanForLine(lines, fenceStartLine),
              });
            }
          } else if (fenceLang === 'mermaid' && !safeMermaid(content)) {
            diagnostics.push({
              line: fenceStartLine,
              column: 1,
              severity: 'error',
              code: 'MERMAID_INVALID',
              message: 'Mermaid diagram is outside the supported safe grammar',
              slideId: slide.id,
              sourceSpan: spanForLine(lines, fenceStartLine),
            });
          }
          fenceMarker = undefined;
          fenceLang = '';
          fenceBody = [];
        }
        continue;
      }
      if (fenceMarker) {
        fenceBody.push(item.text);
        continue;
      }
      if (/^<Flow\b/.test(trimmed)) {
        if (flowDepth++ === 0) {
          flowStepIds = new Set();
          flowArrows = [];
        }
        continue;
      }
      if (trimmed === '</Flow>') {
        if (flowDepth > 0 && --flowDepth === 0) {
          for (const arrow of flowArrows) {
            if (!flowStepIds.has(arrow.from) || !flowStepIds.has(arrow.to)) {
              diagnostics.push({
                line: arrow.line,
                column: 1,
                severity: 'warning',
                code: 'FLOW_ARROW_TARGET',
                message: `Arrow "${arrow.from}" -> "${arrow.to}" references an unknown Step id`,
                slideId: slide.id,
                sourceSpan: spanForLine(lines, arrow.line),
              });
            }
          }
        }
        continue;
      }
      if (flowDepth > 0) {
        const stepId = /^<Step\b[^>]*\bid="([A-Za-z][\w-]*)"/.exec(trimmed)?.[1];
        if (stepId) flowStepIds.add(stepId);
        const arrowMatch = /^<Arrow\b(.*)$/.exec(trimmed);
        if (arrowMatch) {
          const from = /\bfrom="([^"]+)"/.exec(arrowMatch[1])?.[1];
          const to = /\bto="([^"]+)"/.exec(arrowMatch[1])?.[1];
          if (from && to) flowArrows.push({ from, to, line: item.line });
        }
      }
      const strippedCode = item.text.replace(/`+[^`]*`+/g, match => ' '.repeat(match.length));
      for (const iconMatch of strippedCode.matchAll(/<Icon\b([^>]*)\/>/g)) {
        const iconName = /\bname="([^"]*)"/.exec(iconMatch[1])?.[1];
        if (!iconName || !isValidIconName(iconName.trim().toLowerCase())) {
          diagnostics.push({
            line: item.line,
            column: (iconMatch.index ?? 0) + 1,
            severity: 'warning',
            code: 'ICON_UNKNOWN',
            message: `Unknown bundled icon "${iconName ?? ''}"`,
            slideId: slide.id,
            sourceSpan: spanForLine(lines, item.line, (iconMatch.index ?? 0) + 1),
          });
        }
      }
      for (const cardIconMatch of strippedCode.matchAll(/<Card\b[^>]*\bicon="([^"]*)"/g)) {
        if (!isValidIconName(cardIconMatch[1].trim().toLowerCase())) {
          diagnostics.push({
            line: item.line,
            column: (cardIconMatch.index ?? 0) + 1,
            severity: 'warning',
            code: 'ICON_UNKNOWN',
            message: `Unknown Card icon "${cardIconMatch[1]}"`,
            slideId: slide.id,
            sourceSpan: spanForLine(lines, item.line, (cardIconMatch.index ?? 0) + 1),
          });
        }
      }
      for (const zoomDir of extractZoomDirectives(item.text)) {
        const resolved = resolveZoomTargetSlide(compilation.deck.slides, zoomDir.kind, zoomDir.target);
        if (!resolved) {
          diagnostics.push({
            line: item.line,
            column: zoomDir.index + 1,
            severity: 'warning',
            code: 'SLIDE_ZOOM_UNKNOWN',
            message: zoomDir.kind === 'section'
              ? `SectionZoom "${zoomDir.target}" does not match any slide section`
              : `SlideZoom "${zoomDir.target}" targets an unknown slide id`,
            slideId: slide.id,
            sourceSpan: spanForLine(lines, item.line, zoomDir.index + 1),
          });
        }
      }
      for (const audioTagMatch of strippedCode.matchAll(/<Audio\b([^>]*)\/>/g)) {
        const src = /\bsrc="([^"]*)"/.exec(audioTagMatch[1])?.[1] ?? '';
        const col = (audioTagMatch.index ?? 0) + 1;
        const rel = parseAudioAssetReference(src);
        if (!rel) {
          diagnostics.push({
            line: item.line,
            column: col,
            severity: 'warning',
            code: 'ASSET_DISALLOWED',
            message: `Disallowed or unsupported audio path "${src}" (use relative assets/<name>.mp3, .wav, .ogg, or .m4a)`,
            slideId: slide.id,
            permissionBlocked: true,
            sourceSpan: spanForLine(lines, item.line, col),
          });
        } else if (options?.checkAsset) {
          const state = await options.checkAsset(rel);
          if (state !== 'ok') {
            diagnostics.push({
              line: item.line,
              column: col,
              severity: 'warning',
              code: state === 'symlink' ? 'ASSET_SYMLINK' : 'ASSET_MISSING',
              message: state === 'symlink'
                ? `Audio asset "assets/${rel}" is a symlink and will not be served`
                : `Audio asset "assets/${rel}" was not found`,
              slideId: slide.id,
              ...(state === 'symlink' ? { permissionBlocked: true } : {}),
              sourceSpan: spanForLine(lines, item.line, col),
            });
          }
        }
      }
      for (const videoTagMatch of strippedCode.matchAll(/<Video\b([^>]*)\/>/g)) {
        const attrsText = videoTagMatch[1];
        const src = /\bsrc="([^"]*)"/.exec(attrsText)?.[1] ?? '';
        const poster = /\bposter="([^"]*)"/.exec(attrsText)?.[1];
        const col = (videoTagMatch.index ?? 0) + 1;
        const rel = parseVideoAssetReference(src);
        if (!rel) {
          diagnostics.push({
            line: item.line,
            column: col,
            severity: 'warning',
            code: 'ASSET_DISALLOWED',
            message: `Disallowed or unsupported video path "${src}" (use relative assets/<name>.mp4 or .webm)`,
            slideId: slide.id,
            permissionBlocked: true,
            sourceSpan: spanForLine(lines, item.line, col),
          });
        } else if (options?.checkAsset) {
          const state = await options.checkAsset(rel);
          if (state !== 'ok') {
            diagnostics.push({
              line: item.line,
              column: col,
              severity: 'warning',
              code: state === 'symlink' ? 'ASSET_SYMLINK' : 'ASSET_MISSING',
              message: state === 'symlink'
                ? `Video asset "assets/${rel}" is a symlink and will not be served`
                : `Video asset "assets/${rel}" was not found`,
              slideId: slide.id,
              ...(state === 'symlink' ? { permissionBlocked: true } : {}),
              sourceSpan: spanForLine(lines, item.line, col),
            });
          }
        }
        if (poster !== undefined && poster !== sampleImageReference) {
          const posterRel = parseAssetReference(poster);
          if (!posterRel) {
            diagnostics.push({
              line: item.line,
              column: col,
              severity: 'warning',
              code: 'ASSET_DISALLOWED',
              message: `Disallowed video poster path "${poster}" (use relative assets/<name> image)`,
              slideId: slide.id,
              permissionBlocked: true,
              sourceSpan: spanForLine(lines, item.line, col),
            });
          } else if (options?.checkAsset) {
            const pState = await options.checkAsset(posterRel);
            if (pState !== 'ok') {
              diagnostics.push({
                line: item.line,
                column: col,
                severity: 'warning',
                code: pState === 'symlink' ? 'ASSET_SYMLINK' : 'ASSET_MISSING',
                message: pState === 'symlink'
                  ? `Video poster "assets/${posterRel}" is a symlink and will not be served`
                  : `Video poster "assets/${posterRel}" was not found`,
                slideId: slide.id,
                ...(pState === 'symlink' ? { permissionBlocked: true } : {}),
                sourceSpan: spanForLine(lines, item.line, col),
              });
            }
          }
        }
      }
      for (const sandboxTagMatch of strippedCode.matchAll(/<Sandbox\b([^>]*)\/>/g)) {
        const src = /\bsrc="([^"]*)"/.exec(sandboxTagMatch[1])?.[1] ?? '';
        const col = (sandboxTagMatch.index ?? 0) + 1;
        const rel = parseIslandAssetReference(src);
        if (!rel) {
          diagnostics.push({
            line: item.line,
            column: col,
            severity: 'warning',
            code: 'ASSET_DISALLOWED',
            message: `Disallowed or unsupported sandbox island "${src}" (use relative assets/<name>.island.html, .tsx, .jsx, .ts, or .js)`,
            slideId: slide.id,
            permissionBlocked: true,
            sourceSpan: spanForLine(lines, item.line, col),
          });
        } else if (options?.checkAsset) {
          const state = await options.checkAsset(rel);
          if (state !== 'ok') {
            diagnostics.push({
              line: item.line,
              column: col,
              severity: 'warning',
              code: state === 'symlink' ? 'ASSET_SYMLINK' : 'ASSET_MISSING',
              message: state === 'symlink'
                ? `Sandbox island "assets/${rel}" is a symlink and will not be served`
                : `Sandbox island "assets/${rel}" was not found`,
              slideId: slide.id,
              ...(state === 'symlink' ? { permissionBlocked: true } : {}),
              sourceSpan: spanForLine(lines, item.line, col),
            });
          }
        }
      }
      if (/^<Panels\b/.test(trimmed)) { panelsDepth++; continue; }
      if (trimmed === '</Panels>') { if (panelsDepth > 0) panelsDepth--; continue; }
      if (/^<(?:Banner|Box|Card|Split|Cards|Steps|BadgeList|Table)\b/.test(trimmed)) { structuredDepth++; continue; }
      if (/^<\/(?:Banner|Box|Card|Split|Cards|Steps|BadgeList|Table)>$/.test(trimmed)) { if (structuredDepth > 0) structuredDepth--; continue; }
      const isComponentWrapper = /^<\/?(?:Banner|Box|Cards|Card|Col|Callout|Flow|Lane|Step|Panels|Panel|Split|Stack|Steps|StepItem|SectionLabel|BadgeList|BadgeRow|Table)\b.*>$/.test(trimmed) || /^<(?:Arrow|Stat|Icon|SlideZoom|SectionZoom|Audio|Video|Sandbox)\b.*\/>$/.test(trimmed);
      if (trimmed && flowDepth === 0 && panelsDepth === 0 && structuredDepth === 0 && !isComponentWrapper) {
        proseLines++;
        proseChars += trimmed.length;
      }
      for (const match of strippedCode.matchAll(imagePattern)) {
        const alt = match[1].trim();
        const src = match[2];
        const col = (match.index ?? 0) + 1;
        if (!alt) {
          diagnostics.push({
            line: item.line,
            column: col,
            severity: 'warning',
            code: 'IMAGE_ALT_MISSING',
            message: `Image "${src}" is missing descriptive alt text`,
            slideId: slide.id,
            sourceSpan: spanForLine(lines, item.line, col),
          });
        }
        if (src === sampleImageReference) continue;
        const rel = parseAssetReference(src);
        if (!rel) {
          diagnostics.push({
            line: item.line,
            column: col,
            severity: 'warning',
            code: 'ASSET_DISALLOWED',
            message: `Disallowed or external image path "${src}" (use relative assets/<name>)`,
            slideId: slide.id,
            permissionBlocked: true,
            sourceSpan: spanForLine(lines, item.line, col),
          });
          continue;
        }
        if (options?.checkAsset) {
          const state = await options.checkAsset(rel);
          if (state === 'symlink') {
            diagnostics.push({
              line: item.line,
              column: col,
              severity: 'warning',
              code: 'ASSET_SYMLINK',
              message: `Image asset "assets/${rel}" is a symlink and will not be served`,
              slideId: slide.id,
              permissionBlocked: true,
              sourceSpan: spanForLine(lines, item.line, col),
            });
          } else if (state === 'missing') {
            diagnostics.push({
              line: item.line,
              column: col,
              severity: 'warning',
              code: 'ASSET_MISSING',
              message: `Image asset "assets/${rel}" was not found`,
              slideId: slide.id,
              sourceSpan: spanForLine(lines, item.line, col),
            });
          }
        }
      }
      for (const match of strippedCode.matchAll(linkPattern)) {
        const href = match[2];
        const col = (match.index ?? 0) + 1;
        const parsed = parseSlideLink(href);
        if (parsed.kind === 'slide' && !knownSlideIds.has(parsed.slideId)) {
          diagnostics.push({
            line: item.line,
            column: col,
            severity: 'warning',
            code: 'SLIDE_LINK_UNKNOWN',
            message: `Slide link "${href}" targets unknown slide "${parsed.slideId}"`,
            slideId: slide.id,
            sourceSpan: spanForLine(lines, item.line, col),
          });
        } else if (parsed.kind === 'invalid') {
          diagnostics.push({
            line: item.line,
            column: col,
            severity: 'warning',
            code: 'LINK_DISALLOWED',
            message: `Disallowed or malformed link "${href}" (use https://, http://, mailto:, or #slide-id)`,
            slideId: slide.id,
            sourceSpan: spanForLine(lines, item.line, col),
          });
        }
      }
    }

    if (proseLines > 18 || proseChars > 1200) {
      diagnostics.push({
        line: directiveLine,
        column: 1,
        severity: 'warning',
        code: 'SLIDE_DENSE',
        message: `Slide "${slide.id}" is dense (${proseLines} lines, ${proseChars} chars); consider splitting or using reveals`,
        slideId: slide.id,
        sourceSpan: spanForLine(lines, directiveLine),
      });
    }
  }

  const hasErrors = diagnostics.some(diag => diag.severity === 'error');
  return {
    compilation: hasErrors ? { deck: null, diagnostics: compilation.diagnostics } : compilation,
    diagnostics,
  };
}

export async function checkAssetAtDirectory(deckDir: string, relPath: string, root = libraryRoot): Promise<'ok' | 'missing' | 'symlink'> {
  for (const candidate of [join(deckDir, 'assets', ...relPath.split('/')), join(root, 'assets', ...relPath.split('/'))]) {
    let info;
    try { info = await stat(candidate); }
    catch (error) {
      if (error instanceof Error && 'code' in error && ['ENOENT', 'ENOTDIR'].includes(String(error.code))) continue;
      throw error;
    }
    if (await hasSymlink(candidate)) return 'symlink';
    const maxBytes = /\.island\.(?:html|tsx|jsx|ts|js)$/i.test(relPath)
      ? 512_000
      : /\.(?:csv|json)$/i.test(relPath)
        ? 1_000_000
        : /\.(?:mp3|wav|ogg|m4a)$/i.test(relPath)
          ? 25_000_000
          : /\.(?:mp4|webm)$/i.test(relPath)
            ? 50_000_000
            : 10_000_000;
    if (info.isFile() && info.size <= maxBytes) return 'ok';
  }
  return 'missing';
}

export async function runLintCli(
  rawArgs: string[],
  io: { stdout: (line: string) => void; stderr: (line: string) => void } = {
    stdout: line => console.log(line),
    stderr: line => console.error(line),
  },
): Promise<number> {
  const jsonMode = rawArgs.includes('--json');
  const targets = rawArgs.filter(arg => arg !== '--json' && !arg.startsWith('-'));
  if (!targets.length) {
    io.stderr('Usage: slides lint [--json] <deck.mdx|deck.md> [...]');
    return 2;
  }

  let hasIoFailure = false;
  let hasPermissionBlock = false;
  let hasContentError = false;
  const reports: Array<{ file: string; status: string; diagnostics: LintDiagnostic[] }> = [];

  for (const target of targets) {
    const resolved = resolve(target);
    const ext = extname(resolved).toLowerCase();
    if (ext !== '.md' && ext !== '.mdx') {
      hasIoFailure = true;
      io.stderr(`${target}: Unsupported file extension (expected .md or .mdx)`);
      reports.push({ file: target, status: 'io-error', diagnostics: [] });
      continue;
    }
    let symlink: boolean;
    try {
      symlink = await hasSymlink(resolved);
    } catch (error) {
      hasIoFailure = true;
      io.stderr(`${target}: ${error instanceof Error && 'code' in error && error.code === 'ENOENT' ? 'File not found' : 'Cannot access file'}`);
      reports.push({ file: target, status: 'io-error', diagnostics: [] });
      continue;
    }
    if (symlink) {
      hasPermissionBlock = true;
      io.stderr(`${target}: Permission blocked (symlink paths are not allowed)`);
      reports.push({ file: target, status: 'permission-blocked', diagnostics: [] });
      continue;
    }
    let fileStat;
    let source: string;
    try {
      fileStat = await stat(resolved);
      if (!fileStat.isFile()) {
        hasIoFailure = true;
        io.stderr(`${target}: Not a regular file`);
        reports.push({ file: target, status: 'io-error', diagnostics: [] });
        continue;
      }
      source = await readFile(resolved, 'utf8');
    } catch {
      hasIoFailure = true;
      io.stderr(`${target}: Cannot read file`);
      reports.push({ file: target, status: 'io-error', diagnostics: [] });
      continue;
    }

    const title = basename(resolved).replace(/\.(md|mdx)$/i, '');
    const deckDir = dirname(resolved);
    const { diagnostics } = await lintDeck(source, {
      filenameTitle: title,
      checkAsset: rel => checkAssetAtDirectory(deckDir, rel),
    });

    if (diagnostics.some(diag => diag.permissionBlocked)) hasPermissionBlock = true;
    if (diagnostics.some(diag => diag.severity === 'error')) hasContentError = true;

    reports.push({ file: target, status: diagnostics.length ? 'diagnostics' : 'ok', diagnostics });
    if (!jsonMode) {
      if (!diagnostics.length) {
        io.stdout(`${target}: OK`);
      } else {
        for (const diag of diagnostics) {
          const loc = `${target}:${diag.line}:${diag.column}`;
          const slideSuffix = diag.slideId ? ` [slide=${diag.slideId}]` : '';
          const writer = diag.severity === 'error' || diag.permissionBlocked ? io.stderr : io.stdout;
          writer(`${loc}: ${diag.severity.toUpperCase()} ${diag.code}${slideSuffix}: ${diag.message}`);
        }
      }
    }
  }

  if (jsonMode) io.stdout(JSON.stringify(reports, null, 2));
  if (hasIoFailure) return 2;
  if (hasPermissionBlock) return 3;
  if (hasContentError) return 1;
  return 0;
}
