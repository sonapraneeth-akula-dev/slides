import { describe, expect, test } from 'bun:test';
import { compileDeck } from '../src/deck';
import { resolveMorphCandidatePairs, sanitizeMorphToken } from '../src/morph';
import { fenceMeta } from '../src/render';
import { computeStageTransition } from '../src/stage-view';

describe('Shared-Element Morph Transition (B-15)', () => {
  test('compiles morph transition preset on master and per-slide directives and activates stage transition', () => {
    const compiled = compileDeck([
      '---',
      'slides:',
      '  formatVersion: 1',
      '  master: { transition: "morph" }',
      '---',
      '::slide{id="s1"}',
      '# System Architecture',
      '<Card id="gateway" title="API Gateway">v1</Card>',
      '::slide{id="s2" transition="morph"}',
      '# System Architecture',
      '<Card id="gateway" title="API Gateway">v2</Card>',
    ].join('\n'));
    expect(compiled.diagnostics).toEqual([]);
    expect(compiled.deck?.master.transition).toBe('morph');
    expect(compiled.deck?.slides[1]?.transition).toBe('morph');

    expect(computeStageTransition(
      { sessionId: 'sess-1', slideId: 's1', slideIndex: 0 },
      { sessionId: 'sess-1', slideId: 's2', slideIndex: 1, preset: 'morph', reducedMotion: false },
    )).toEqual({ active: true, preset: 'morph', direction: 'forward' });
  });

  test('sanitizes morph custom-ident tokens, parses code fence morph keys, and matches paired keys across slides', () => {
    expect(sanitizeMorphToken('id', 'API_Gateway')).toBe('morph-id-api-gateway');
    expect(sanitizeMorphToken('heading', 'System Architecture!')).toBe('morph-heading-system-architecture');
    expect(sanitizeMorphToken('id', '   ')).toBeNull();

    const meta = fenceMeta('ts title="server.ts" morph="http-handler" showLineNumbers {1-3}');
    expect(meta.morph).toBe('http-handler');
    expect(meta.title).toBe('server.ts');

    const slideA = ['morph-heading-arch', 'morph-id-gateway', 'morph-step-ingest'];
    const slideB = ['morph-heading-arch', 'morph-step-ingest', 'morph-id-worker'];
    expect(resolveMorphCandidatePairs(slideA, slideB)).toEqual(['morph-heading-arch', 'morph-step-ingest']);
  });
});
