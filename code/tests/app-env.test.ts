import { expect, test } from 'bun:test';
import { envHostPort, envLibraryRoot, isProxyHost } from '../src/app-env';

test('maps APP_ENV to deterministic ports and per-env library roots', () => {
  expect(envHostPort('test')).toBe(18064);
  expect(envHostPort('ppe')).toBe(18067);
  expect(envHostPort('prod')).toBe(18068);
  expect(envHostPort('dev')).toBe(20062);
  expect(envHostPort(undefined)).toBeUndefined();
  expect(envLibraryRoot('ppe', '/r')).toBe('/r/data/ppe');
  expect(envLibraryRoot('bogus', '/r')).toBeUndefined();
});

test('accepts *.prayoga.in hosts only when an environment is active', () => {
  const prev = process.env.APP_ENV;
  try {
    delete process.env.APP_ENV;
    expect(isProxyHost('slides.prayoga.in', null)).toBe(false);
    process.env.APP_ENV = 'prod';
    expect(isProxyHost('slides.prayoga.in', 'https://slides.prayoga.in')).toBe(true);
    expect(isProxyHost('slides.prayoga.in', 'https://evil.example')).toBe(false);
    expect(isProxyHost('evil.example', null)).toBe(false);
  } finally {
    if (prev === undefined) delete process.env.APP_ENV;
    else process.env.APP_ENV = prev;
  }
});
