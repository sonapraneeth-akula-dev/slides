import { constants } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import type * as real from 'node:fs/promises';
import type { ProfileFiles } from '@web-kit/profiles/server';

export type LibraryFs = Pick<typeof real,
  'copyFile' | 'link' | 'lstat' | 'mkdir' | 'open' | 'readFile' | 'readdir' | 'realpath' | 'rename' | 'stat' | 'unlink' | 'writeFile'>;

interface Entry { data: Buffer; ino: number; mtimeMs: number }
type Flags = string | number | undefined;

function fsError(code: string, syscall: string, path: unknown): NodeJS.ErrnoException {
  return Object.assign(new Error(`${code}: ${syscall} '${String(path)}'`), { code, syscall, path: String(path) });
}

const bytes = (data: unknown): Buffer =>
  typeof data === 'string' ? Buffer.from(data, 'utf8') : Buffer.from(data as Uint8Array);

/**
 * The subset of node:fs/promises the library uses, over a ProfileFiles store mounted at `root`.
 * Everything is held in memory and each change is written through, so a protected profile's decks
 * never exist as plaintext on disk. Directories are implicit; only files are stored.
 */
export class MemoryFs {
  private readonly files = new Map<string, Entry>();
  private readonly dirs = new Set<string>();
  private nextIno = 1;
  private closed = false;

  constructor(private readonly store: ProfileFiles, readonly root: string) {
    for (const name of store.list()) this.files.set(name, { data: Buffer.from(store.read(name)!), ino: 0, mtimeMs: 0 });
  }

  close(): void {
    this.closed = true;
    this.files.clear();
    this.dirs.clear();
  }

  /** The mount-relative POSIX name, or '' for the mount itself. Anything outside the mount does not exist. */
  private key(path: unknown, syscall: string): string {
    const rel = relative(this.root, resolve(String(path)));
    if (rel === '') return '';
    if (rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) throw fsError('ENOENT', syscall, path);
    return rel.split(sep).join('/');
  }

  private isDir(key: string): boolean {
    if (key === '' || this.dirs.has(key)) return true;
    const prefix = `${key}/`;
    for (const name of this.files.keys()) if (name.startsWith(prefix)) return true;
    return false;
  }

  private parentOf(key: string): string {
    const slash = key.lastIndexOf('/');
    return slash < 0 ? '' : key.slice(0, slash);
  }

  private checkParents(key: string, syscall: string, path: unknown): void {
    for (let parent = this.parentOf(key); parent; parent = this.parentOf(parent)) {
      if (this.files.has(parent)) throw fsError('ENOTDIR', syscall, path);
    }
  }

  private requireParent(key: string, syscall: string, path: unknown): void {
    this.checkParents(key, syscall, path);
    if (!this.isDir(this.parentOf(key))) throw fsError('ENOENT', syscall, path);
  }

  private commit(key: string, data: Buffer): void {
    if (this.closed) throw new Error('This profile is locked.');
    this.store.write(key, data);
    const previous = this.files.get(key);
    this.files.set(key, { data, ino: previous?.ino || this.nextIno++, mtimeMs: Date.now() });
  }

  private remove(key: string): void {
    if (this.closed) throw new Error('This profile is locked.');
    this.store.remove(key);
    this.files.delete(key);
  }

  private fileAt(path: unknown, syscall: string): { key: string; entry: Entry } {
    const key = this.key(path, syscall);
    const entry = this.files.get(key);
    if (entry) return { key, entry };
    if (this.isDir(key)) throw fsError('EISDIR', syscall, path);
    this.checkParents(key, syscall, path);
    throw fsError('ENOENT', syscall, path);
  }

  private makeStats(entry: Entry | null) {
    return {
      isFile: () => entry !== null,
      isDirectory: () => entry === null,
      isSymbolicLink: () => false,
      size: entry?.data.length ?? 0,
      mtimeMs: entry?.mtimeMs ?? 0,
      dev: 0,
      ino: entry?.ino ?? 0,
      mode: entry ? 0o100644 : 0o40755,
    };
  }

  private stat = async (path: unknown) => {
    const key = this.key(path, 'stat');
    const entry = this.files.get(key);
    if (entry) return this.makeStats(entry);
    this.checkParents(key, 'stat', path);
    if (this.isDir(key)) return this.makeStats(null);
    throw fsError('ENOENT', 'stat', path);
  };

  private readFile = async (path: unknown, options?: unknown) => {
    const { entry } = this.fileAt(path, 'open');
    const encoding = typeof options === 'string' ? options : (options as { encoding?: BufferEncoding } | undefined)?.encoding;
    return encoding ? entry.data.toString(encoding as BufferEncoding) : Buffer.from(entry.data);
  };

  private writeData(path: unknown, data: unknown, flag: Flags): void {
    const key = this.key(path, 'open');
    if (key === '' || this.isDir(key)) throw fsError('EISDIR', 'open', path);
    this.requireParent(key, 'open', path);
    if (flag === 'wx' && this.files.has(key)) throw fsError('EEXIST', 'open', path);
    this.commit(key, bytes(data));
  }

  private writeFile = async (path: unknown, data: unknown, options?: unknown) => {
    const flag = typeof options === 'object' && options ? (options as { flag?: Flags }).flag : undefined;
    this.writeData(path, data, flag);
  };

  private open = async (path: unknown, flags?: Flags) => {
    const key = this.key(path, 'open');
    const noop = async () => {};
    if (flags === 'r' || flags === undefined) {
      if (!this.files.has(key) && !this.isDir(key)) throw fsError('ENOENT', 'open', path);
      return { sync: noop, close: noop, writeFile: async () => { throw fsError('EBADF', 'write', path); } };
    }
    this.writeData(path, '', flags);
    return { sync: noop, close: noop, writeFile: async (data: unknown) => this.writeData(path, data, 'w') };
  };

  private copyFile = async (source: unknown, destination: unknown, mode = 0) => {
    const { entry } = this.fileAt(source, 'copyfile');
    this.writeData(destination, entry.data, mode & constants.COPYFILE_EXCL ? 'wx' : 'w');
  };

  // A hard link is a copy here: the library only links to rename a deck, then unlinks the source.
  private link = async (source: unknown, destination: unknown) => {
    const { entry } = this.fileAt(source, 'link');
    this.writeData(destination, entry.data, 'wx');
  };

  private rename = async (source: unknown, destination: unknown) => {
    const { key, entry } = this.fileAt(source, 'rename');
    const target = this.key(destination, 'rename');
    if (this.isDir(target)) throw fsError('EISDIR', 'rename', destination);
    this.requireParent(target, 'rename', destination);
    this.commit(target, entry.data);
    if (target !== key) this.remove(key);
  };

  private unlink = async (path: unknown) => {
    this.remove(this.fileAt(path, 'unlink').key);
  };

  private mkdir = async (path: unknown, options?: unknown) => {
    const key = this.key(path, 'mkdir');
    const recursive = typeof options === 'object' && options !== null && (options as { recursive?: boolean }).recursive === true;
    if (this.files.has(key) || (!recursive && this.isDir(key))) throw fsError('EEXIST', 'mkdir', path);
    if (!recursive) this.requireParent(key, 'mkdir', path);
    else this.checkParents(key, 'mkdir', path);
    for (let dir = key; dir; dir = this.parentOf(dir)) this.dirs.add(dir);
  };

  private readdir = async (path: unknown, options?: unknown) => {
    const key = this.key(path, 'scandir');
    if (this.files.has(key)) throw fsError('ENOTDIR', 'scandir', path);
    if (!this.isDir(key)) throw fsError('ENOENT', 'scandir', path);
    const prefix = key ? `${key}/` : '';
    const children = new Map<string, boolean>();
    for (const name of this.files.keys()) {
      if (!name.startsWith(prefix)) continue;
      const rest = name.slice(prefix.length);
      const slash = rest.indexOf('/');
      children.set(slash < 0 ? rest : rest.slice(0, slash), slash < 0);
    }
    for (const dir of this.dirs) {
      if (!dir.startsWith(prefix) || dir === key) continue;
      const rest = dir.slice(prefix.length);
      const name = rest.split('/')[0]!;
      if (!children.has(name)) children.set(name, false);
    }
    const names = [...children.keys()].sort();
    if (!(typeof options === 'object' && options !== null && (options as { withFileTypes?: boolean }).withFileTypes)) return names;
    return names.map(name => ({
      name,
      isFile: () => children.get(name) === true,
      isDirectory: () => children.get(name) === false,
      isSymbolicLink: () => false,
    }));
  };

  private realpath = async (path: unknown) => {
    await this.stat(path);
    return resolve(String(path));
  };

  asFs(): LibraryFs {
    return {
      copyFile: this.copyFile, link: this.link, lstat: this.stat, mkdir: this.mkdir, open: this.open,
      readFile: this.readFile, readdir: this.readdir, realpath: this.realpath, rename: this.rename,
      stat: this.stat, unlink: this.unlink, writeFile: this.writeFile,
    } as unknown as LibraryFs;
  }
}
