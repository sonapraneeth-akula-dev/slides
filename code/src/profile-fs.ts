import { AsyncLocalStorage } from 'node:async_hooks';
import { randomBytes } from 'node:crypto';
import * as realFs from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { envLibraryRoot } from './app-env';
import type { LibraryFs } from './memory-fs';

export interface Roots {
  readonly libraryRoot: string;
  readonly presentationsRoot: string;
  readonly featureToursRoot: string;
  readonly templatesRoot: string;
}

/** Everything the library keeps per profile: where it lives, how to reach it, and its in-process state. */
export interface LibraryContext {
  readonly id: string;
  /** False for the Default profile, whose decks are plain files on the real disk. */
  readonly protected: boolean;
  readonly fs: LibraryFs;
  readonly roots: Roots;
  readonly dispose?: () => void;
  /** Part of this profile's asset URLs, which the browser loads without the profile's key. */
  readonly assetToken: string;
  readonly locks: Map<string, Promise<unknown>>;
  readonly verifiedAncestors: Set<string>;
  indexLock: Promise<unknown>;
  migration?: Promise<void>;
}

export const defaultLibraryRoot = join(homedir(), '.slides');
const envRoot = process.env.SLIDES_LIBRARY === undefined ? envLibraryRoot() : undefined;
export const overriddenRoot = process.env.SLIDES_LIBRARY !== undefined || envRoot !== undefined;
export const libraryRoot = resolve(process.env.SLIDES_LIBRARY ?? envRoot ?? defaultLibraryRoot);
export const presentationsRoot = overriddenRoot ? join(libraryRoot, 'presentations') : join(homedir(), 'Presentations');
export const featureToursRoot = join(libraryRoot, 'feature-tours');
export const templatesRoot = join(libraryRoot, 'templates');

export function newLibraryContext(
  id: string, isProtected: boolean, fs: LibraryFs, roots: Roots, dispose?: () => void,
): LibraryContext {
  return { id, protected: isProtected, fs, roots, dispose, assetToken: randomBytes(24).toString('base64url'), locks: new Map(), verifiedAncestors: new Set(), indexLock: Promise.resolve() };
}

export const defaultContext = newLibraryContext('default', false, realFs as unknown as LibraryFs, {
  libraryRoot, presentationsRoot, featureToursRoot, templatesRoot,
});

/** A mount point that exists only in memory, so stray real-disk access can never find a protected deck. */
export function protectedRoots(profileId: string): Roots {
  const root = join(resolve(sep), '.slides-protected', profileId);
  return {
    libraryRoot: root,
    presentationsRoot: join(root, 'presentations'),
    featureToursRoot: join(root, 'feature-tours'),
    templatesRoot: join(root, 'templates'),
  };
}

const storage = new AsyncLocalStorage<LibraryContext>();

/** The profile the current request runs for; the Default profile outside any request (CLI, scripts). */
export const current = (): LibraryContext => storage.getStore() ?? defaultContext;
export const roots = (): Roots => current().roots;
export const runInProfile = <R>(context: LibraryContext, run: () => R): R => storage.run(context, run);

const delegate = <K extends keyof LibraryFs>(name: K): LibraryFs[K] =>
  ((...args: unknown[]) => (current().fs[name] as (...a: unknown[]) => unknown)(...args)) as LibraryFs[K];

export const copyFile = delegate('copyFile');
export const link = delegate('link');
export const lstat = delegate('lstat');
export const mkdir = delegate('mkdir');
export const open = delegate('open');
export const readFile = delegate('readFile');
export const readdir = delegate('readdir');
export const realpath = delegate('realpath');
export const rename = delegate('rename');
export const stat = delegate('stat');
export const unlink = delegate('unlink');
export const writeFile = delegate('writeFile');
