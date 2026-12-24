import { describe, expect, test } from 'bun:test';
import { lintDeck } from '../src/lint';
import { parseSlideLink, type ParsedSlideLink } from '../src/slide-link';

describe('slide link parsing and lint validation', () => {
  const cases: ReadonlyArray<{ input: string; expected: ParsedSlideLink }> = [
    { input: '#arch-overview', expected: { kind: 'slide', slideId: 'arch-overview', href: '#arch-overview' } },
    { input: 'slide:deep_dive_2', expected: { kind: 'slide', slideId: 'deep_dive_2', href: '#deep_dive_2' } },
    { input: 'https://astro.build/docs', expected: { kind: 'external', href: 'https://astro.build/docs' } },
    { input: 'http://localhost:8080/health', expected: { kind: 'external', href: 'http://localhost:8080/health' } },
    { input: 'mailto:team@example.com', expected: { kind: 'external', href: 'mailto:team@example.com' } },
    { input: '#', expected: { kind: 'invalid' } },
    { input: '#123-bad', expected: { kind: 'invalid' } },
    { input: 'javascript:alert(1)', expected: { kind: 'invalid' } },
    { input: 'data:text/html,<script>', expected: { kind: 'invalid' } },
    { input: '../secret.mdx', expected: { kind: 'invalid' } },
  ];

  for (const { input, expected } of cases) {
    test(`classifies "${input}" as ${expected.kind}`, () => {
      expect(parseSlideLink(input)).toEqual(expected);
    });
  }

  test('warns on unknown slide-jump targets and disallowed link schemes while accepting valid targets', async () => {
    const source = [
      '::slide{id="intro"}',
      '# Intro',
      'Go to [Architecture](#arch) or [Docs](https://example.com) or [Missing](#nope) or [Bad](javascript:void(0)).',
      '',
      '::slide{id="arch"}',
      '# Architecture',
      'Back via [Intro](slide:intro).',
    ].join('\n');

    const result = await lintDeck(source);
    const codes = result.diagnostics.map(item => item.code);
    expect(codes).toContain('SLIDE_LINK_UNKNOWN');
    expect(codes).toContain('LINK_DISALLOWED');
    expect(result.diagnostics.filter(item => item.code === 'SLIDE_LINK_UNKNOWN')).toHaveLength(1);
    expect(result.diagnostics.find(item => item.code === 'SLIDE_LINK_UNKNOWN')?.message).toContain('nope');
  });
});
