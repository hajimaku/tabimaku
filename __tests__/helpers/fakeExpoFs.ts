/**
 * expo-file-system（新API: File / Directory / Paths）の最小限の偽実装。
 * Node の fs で一時フォルダ上に再現し、サービス層（バックアップ・復元）をテストする。
 */
import * as fs from 'node:fs';
import * as path from 'node:path';

let root = '';
export function setFsRoot(dir: string) {
  root = dir;
  fs.mkdirSync(path.join(root, 'document'), { recursive: true });
  fs.mkdirSync(path.join(root, 'cache'), { recursive: true });
}

type Part = string | File | Directory;
const toPath = (parts: Part[]): string =>
  path.join(...parts.map((p) => (typeof p === 'string' ? p.replace(/^file:\/\//, '') : p.path)));

export enum FileMode { ReadWrite = 'rw', ReadOnly = 'r', WriteOnly = 'w', Append = 'wa', Truncate = 'wt' }

export class Directory {
  path: string;
  constructor(...parts: Part[]) { this.path = toPath(parts); }
  get uri() { return 'file://' + this.path + '/'; }
  get name() { return path.basename(this.path); }
  get exists() { return fs.existsSync(this.path) && fs.statSync(this.path).isDirectory(); }
  create(opts: { intermediates?: boolean; idempotent?: boolean } = {}) {
    if (this.exists) { if (opts.idempotent) return; throw new Error('exists'); }
    fs.mkdirSync(this.path, { recursive: !!opts.intermediates });
  }
  delete() { fs.rmSync(this.path, { recursive: true }); }
  rename(newName: string) {
    const dest = path.join(path.dirname(this.path), newName);
    if (fs.existsSync(dest)) throw new Error('rename target exists');
    fs.renameSync(this.path, dest);
    this.path = dest;
  }
  list(): (File | Directory)[] {
    return fs.readdirSync(this.path).map((n) => {
      const p = path.join(this.path, n);
      return fs.statSync(p).isDirectory() ? new Directory(p) : new File(p);
    });
  }
}

class Handle {
  offset = 0;
  constructor(private fd: number) {}
  async readBytes(len: number) { return this.readBytesSync(len); }
  readBytesSync(len: number) {
    const buf = Buffer.alloc(len);
    const n = fs.readSync(this.fd, buf, 0, len, this.offset);
    this.offset += n;
    return new Uint8Array(buf.subarray(0, n));
  }
  async writeBytes(b: Uint8Array) { this.writeBytesSync(b); }
  writeBytesSync(b: Uint8Array) { fs.writeSync(this.fd, b, 0, b.length, this.offset); this.offset += b.length; }
  close() { fs.closeSync(this.fd); }
}

export class File {
  path: string;
  constructor(...parts: Part[]) { this.path = toPath(parts); }
  get uri() { return 'file://' + this.path; }
  get name() { return path.basename(this.path); }
  get exists() { return fs.existsSync(this.path) && fs.statSync(this.path).isFile(); }
  get size() { return fs.statSync(this.path).size; }
  get lastModified() { return fs.statSync(this.path).mtimeMs; }
  create(opts: { overwrite?: boolean; intermediates?: boolean } = {}) {
    if (opts.intermediates) fs.mkdirSync(path.dirname(this.path), { recursive: true });
    if (this.exists && !opts.overwrite) throw new Error('file exists');
    fs.writeFileSync(this.path, '');
  }
  delete() { fs.rmSync(this.path); }
  write(content: string | Uint8Array) { fs.writeFileSync(this.path, content); }
  textSync() { return fs.readFileSync(this.path, 'utf8'); }
  async bytes() { return new Uint8Array(fs.readFileSync(this.path)); }
  open(mode: FileMode = FileMode.ReadWrite) {
    const flag = mode === FileMode.ReadOnly ? 'r' : mode === FileMode.WriteOnly ? 'w' : 'r+';
    return new Handle(fs.openSync(this.path, flag));
  }
  move(dest: File | Directory) {
    const target = dest instanceof Directory ? path.join(dest.path, this.name) : dest.path;
    fs.renameSync(this.path, target);
    this.path = target;
  }
}

export const Paths = {
  get document() { return new Directory(path.join(root, 'document')); },
  get cache() { return new Directory(path.join(root, 'cache')); },
};
