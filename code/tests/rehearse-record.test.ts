import { describe, expect, test } from 'bun:test';
import { compileDeck } from '../src/deck';
import {
  applyRehearsedDurationsToSource,
  createRehearsalState,
  pauseRehearsal,
  pickSupportedRecordingMime,
  recordingFilename,
  resetRehearsal,
  snapshotRehearsalSplits,
  startRehearsal,
  transitionRehearsalSlide,
} from '../src/rehearse-record';

describe('Rehearse Timings & Local .webm Recording Helpers (B-22)', () => {
  test('accumulates per-slide rehearsal splits across transitions, revisits, pause, and reset', () => {
    let state = createRehearsalState('intro', 1_000);
    state = startRehearsal(state, 'intro', 1_000);
    // Spend 4.2s on intro -> move to demo
    state = transitionRehearsalSlide(state, 'demo', 5_200);
    // Spend 12.6s on demo -> revisit intro
    state = transitionRehearsalSlide(state, 'intro', 17_800);
    // Spend 2.0s more on intro -> pause at 19_800
    state = pauseRehearsal(state, 19_800);

    const summary = snapshotRehearsalSplits(state, { intro: 'Opening', demo: 'Live Demo' }, 25_000);
    expect(summary.active).toBe(false);
    expect(summary.totalMs).toBe(18_800);
    expect(summary.totalFormatted).toBe('00:18');
    expect(summary.splits).toEqual([
      {
        slideId: 'intro',
        title: 'Opening',
        elapsedMs: 6_200,
        seconds: 6,
        formatted: '00:06',
        isCurrent: false,
      },
      {
        slideId: 'demo',
        title: 'Live Demo',
        elapsedMs: 12_600,
        seconds: 13,
        formatted: '00:12',
        isCurrent: false,
      },
    ]);

    const reset = resetRehearsal('demo', 30_000, false);
    expect(snapshotRehearsalSplits(reset, {}, 30_000).totalMs).toBe(0);
  });

  test('writes rehearsed slide durations back into .mdx source directives cleanly', () => {
    const source = [
      '---',
      'slides:',
      '  formatVersion: 1',
      '---',
      '',
      '::slide{id="intro"}',
      '# Opening',
      '',
      '::slide{id="demo" duration="5"}',
      '# Demo',
      '',
    ].join('\n');

    let state = createRehearsalState('intro', 0);
    state = startRehearsal(state, 'intro', 0);
    state = transitionRehearsalSlide(state, 'demo', 8_400);
    state = pauseRehearsal(state, 23_100);

    const summary = snapshotRehearsalSplits(state, {}, 23_100);
    const { text, updatedSlideIds } = applyRehearsedDurationsToSource(source, summary);
    expect(updatedSlideIds).toEqual(['intro', 'demo']);
    expect(text).toContain('::slide{id="intro" duration="8"}');
    expect(text).toContain('::slide{id="demo" duration="15"}');

    const compiled = compileDeck(text).deck!;
    expect(compiled.slides.map(s => s.duration)).toEqual([8, 15]);
  });

  test('selects preferred .webm codec and formats recording download filename', () => {
    expect(pickSupportedRecordingMime(mime => mime === 'video/webm;codecs=vp8,opus')).toBe('video/webm;codecs=vp8,opus');
    expect(pickSupportedRecordingMime(() => false)).toBe('video/webm');
    expect(recordingFilename('Q4 Architecture Review!')).toBe('Q4-Architecture-Review-recording.webm');
  });
});
