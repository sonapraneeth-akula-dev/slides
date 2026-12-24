import { describe, expect, test } from 'bun:test';
import { findSlideAtOffset, findSourceMatches, replaceAllMatches, replaceMatchAt } from '../src/search-replace';

describe('Editor Find & Replace + Slide Jump (B-07)', () => {
  const sample = [
    '---',
    'slides:',
    '  formatVersion: 1',
    '  title: "Latency Guide"',
    '---',
    '',
    '::slide{id="intro"}',
    '# Latency Overview',
    'Tail latency matters.',
    '',
    '::slide{id="code-demo"}',
    '```ts',
    '// ::slide{id="fake-inside-fence"}',
    'const latency = 42;',
    '```',
  ].join('\n');

  test('finds case-insensitive and case-sensitive matches with accurate slideId mapping', () => {
    const insensitive = findSourceMatches(sample, 'latency');
    expect(insensitive.map(m => m.slideId)).toEqual([null, 'intro', 'intro', 'code-demo']);

    const sensitive = findSourceMatches(sample, 'Latency', { caseSensitive: true });
    expect(sensitive.map(m => m.slideId)).toEqual([null, 'intro']);

    const wholeWord = findSourceMatches('cat scatter catalog cat', 'cat', { wholeWord: true });
    expect(wholeWord.map(m => [m.start, m.end])).toEqual([[0, 3], [20, 23]]);

    expect(findSlideAtOffset(sample, sample.indexOf('const latency'))).toBe('code-demo');
  });

  test('replaces single and all matches deterministically', () => {
    const matches = findSourceMatches(sample, 'latency', { caseSensitive: true });
    expect(matches).toHaveLength(2);
    const single = replaceMatchAt(sample, matches[0]!, 'p99 latency');
    expect(single.text).toContain('Tail p99 latency matters.');
    expect(single.text).toContain('const latency = 42;');

    const all = replaceAllMatches(sample, 'latency', 'responseTime');
    expect(all.count).toBe(4);
    expect(all.text).toContain('title: "responseTime Guide"');
    expect(all.text).toContain('const responseTime = 42;');
  });
});
