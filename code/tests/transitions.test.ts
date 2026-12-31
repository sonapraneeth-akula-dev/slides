import { describe, expect, test } from 'bun:test';
import { audienceProjection, compileDeck } from '../src/deck';
import { renderDeck } from '../src/presentation-model';
import { resolveTransition, transitionPresets } from '../src/slide-options';
import { setMaster, setSlideTransition } from '../src/source-edit';
import { computeStageTransition } from '../src/stage-view';

describe('Slide Transition Presets (B-01)', () => {
  test.each([...transitionPresets])('compiles and projects master and per-slide transition "%s"', preset => {
    const source = [
      '---',
      'slides:',
      '  formatVersion: 1',
      `  master: { transition: "${preset}" }`,
      '---',
      '::slide{id="intro"}',
      '# Intro',
      `::slide{id="detail" transition="${preset}"}`,
      '# Detail',
    ].join('\n');
    const result = compileDeck(source);
    expect(result.diagnostics).toEqual([]);
    expect(result.deck?.master.transition).toBe(preset);
    expect(result.deck?.slides[1]?.transition).toBe(preset);

    const projected = audienceProjection(result.deck!, 'detail', 0);
    expect(projected.slide.transition).toBe(preset);

    const rendered = renderDeck(result.deck!);
    expect(rendered.slides[1]?.transition).toBe(preset);
  });

  test('rejects unknown master or slide transition names', () => {
    const badMaster = compileDeck('---\nslides:\n  formatVersion: 1\n  master:\n    transition: spin3d\n---\n::slide{id="s1"}\n# Hi\n');
    expect(badMaster.diagnostics.some(d => d.message.includes('Unknown transition'))).toBe(true);

    const badSlide = compileDeck('::slide{id="s1" transition="explode"}\n# Hi\n');
    expect(badSlide.diagnostics.some(d => d.message.includes('Unknown slide transition'))).toBe(true);
  });

  test('resolves per-slide transition override including explicit cut/none over master preset', () => {
    expect(resolveTransition(undefined, 'fade')).toBe('fade');
    expect(resolveTransition('push', 'fade')).toBe('push');
    expect(resolveTransition('cut', 'slide')).toBe('cut');
    expect(resolveTransition('none', 'push')).toBe('none');
    expect(resolveTransition('invalid', undefined)).toBe('none');
  });

  test('mutates and clears master and per-slide transitions in source', () => {
    const base = '---\nslides:\n  formatVersion: 1\n---\n\n::slide{id="s1"}\n\n# One\n';
    const withMaster = setMaster(base, 'transition', 'slide');
    expect(withMaster).toContain('transition: "slide"');
    const withSlide = setSlideTransition(withMaster, 's1', 'cut');
    expect(withSlide).toContain('::slide{id="s1" transition="cut"}');
    const cleared = setMaster(setSlideTransition(withSlide, 's1', undefined), 'transition', undefined);
    expect(cleared).not.toContain('transition=');
    expect(cleared).not.toContain('transition:');
    expect(() => setMaster(base, 'transition', 'flip')).toThrow('Unknown transition');
    expect(() => setSlideTransition(base, 's1', 'flip')).toThrow('Unknown slide transition');
  });

  test('computes forward/backward stage transition activation while skipping initial render, reveal steps, cut, and reduced motion', () => {
    expect(computeStageTransition(undefined, {
      sessionId: 'sess-1', slideId: 's1', slideIndex: 0, preset: 'fade', reducedMotion: false,
    })).toEqual({ active: false, preset: 'fade', direction: 'forward' });

    expect(computeStageTransition(
      { sessionId: 'sess-1', slideId: 's1', slideIndex: 0 },
      { sessionId: 'sess-1', slideId: 's1', slideIndex: 0, preset: 'fade', reducedMotion: false },
    )).toEqual({ active: false, preset: 'fade', direction: 'forward' });

    expect(computeStageTransition(
      { sessionId: 'sess-1', slideId: 's1', slideIndex: 0 },
      { sessionId: 'sess-1', slideId: 's2', slideIndex: 1, preset: 'push', reducedMotion: false },
    )).toEqual({ active: true, preset: 'push', direction: 'forward' });

    expect(computeStageTransition(
      { sessionId: 'sess-1', slideId: 's2', slideIndex: 1 },
      { sessionId: 'sess-1', slideId: 's1', slideIndex: 0, preset: 'slide', reducedMotion: false },
    )).toEqual({ active: true, preset: 'slide', direction: 'backward' });

    expect(computeStageTransition(
      { sessionId: 'sess-1', slideId: 's1', slideIndex: 0 },
      { sessionId: 'sess-1', slideId: 's2', slideIndex: 1, preset: 'cut', reducedMotion: false },
    )).toEqual({ active: false, preset: 'cut', direction: 'forward' });

    expect(computeStageTransition(
      { sessionId: 'sess-1', slideId: 's1', slideIndex: 0 },
      { sessionId: 'sess-1', slideId: 's2', slideIndex: 1, preset: 'fade', reducedMotion: true },
    )).toEqual({ active: false, preset: 'fade', direction: 'forward' });
  });
});
