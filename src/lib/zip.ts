/**
 * 最小限の ZIP（無圧縮 = STORE）読み書き。
 * 写真は JPEG で既に圧縮済みのため無圧縮で十分。標準的な .zip なので
 * iPhone の「ファイル」アプリでも中身を確認できる。
 *
 * - 書き込みは ByteSink にエントリ単位で追記する（全体をメモリに持たない）
 * - 読み込みは ByteSource から中央ディレクトリを読み、エントリごとに CRC32 を検証する
 */

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(data: Uint8Array, prev = 0): number {
  let c = (prev ^ 0xffffffff) >>> 0;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function utf8Encode(s: string): Uint8Array {
  // Hermes でも TextEncoder は利用可能だが、念のため自前実装も用意
  if (typeof TextEncoder !== 'undefined') {
    try {
      return new TextEncoder().encode(s);
    } catch {
      // フォールバックへ
    }
  }
  const out: number[] = [];
  for (const ch of s) {
    let cp = ch.codePointAt(0)!;
    if (cp < 0x80) out.push(cp);
    else if (cp < 0x800) out.push(0xc0 | (cp >> 6), 0x80 | (cp & 63));
    else if (cp < 0x10000) out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
    else out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
  }
  return Uint8Array.from(out);
}

export function utf8Decode(b: Uint8Array): string {
  if (typeof TextDecoder !== 'undefined') {
    let decoder: TextDecoder | null = null;
    try {
      decoder = new TextDecoder('utf-8', { fatal: true });
    } catch {
      decoder = null; // fatal オプション非対応の環境 → 自前実装
    }
    if (decoder) return decoder.decode(b);
  }
  let s = '';
  for (let i = 0; i < b.length; ) {
    const c = b[i++];
    let cp: number;
    if (c < 0x80) cp = c;
    else if (c >> 5 === 6) cp = ((c & 31) << 6) | (b[i++] & 63);
    else if (c >> 4 === 14) cp = ((c & 15) << 12) | ((b[i++] & 63) << 6) | (b[i++] & 63);
    else cp = ((c & 7) << 18) | ((b[i++] & 63) << 12) | ((b[i++] & 63) << 6) | (b[i++] & 63);
    s += String.fromCodePoint(cp);
  }
  return s;
}

export interface ByteSink {
  write(bytes: Uint8Array): Promise<void>;
}

export interface ByteSource {
  readonly size: number;
  read(offset: number, length: number): Promise<Uint8Array>;
}

export class ZipError extends Error {}

const SIG_LOCAL = 0x04034b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_EOCD = 0x06054b50;
const FLAG_UTF8 = 0x0800;
// 1980-01-01 00:00（DOS 時刻）。中身の日時はマニフェスト側で持つ。
const DOS_TIME = 0;
const DOS_DATE = (0 << 9) | (1 << 5) | 1;

type CentralRecord = { name: Uint8Array; crc: number; size: number; offset: number };

export class ZipWriter {
  private offset = 0;
  private central: CentralRecord[] = [];
  private names = new Set<string>();

  constructor(private sink: ByteSink) {}

  async addFile(name: string, data: Uint8Array): Promise<void> {
    if (this.names.has(name)) throw new ZipError(`duplicate entry: ${name}`);
    if (data.length > 0xfffffffe || this.offset > 0xfffffffe) throw new ZipError('backup too large (4GB)');
    this.names.add(name);
    const nameBytes = utf8Encode(name);
    const crc = crc32(data);
    const h = new Uint8Array(30 + nameBytes.length);
    const v = new DataView(h.buffer);
    v.setUint32(0, SIG_LOCAL, true);
    v.setUint16(4, 20, true);
    v.setUint16(6, FLAG_UTF8, true);
    v.setUint16(8, 0, true); // STORE
    v.setUint16(10, DOS_TIME, true);
    v.setUint16(12, DOS_DATE, true);
    v.setUint32(14, crc, true);
    v.setUint32(18, data.length, true);
    v.setUint32(22, data.length, true);
    v.setUint16(26, nameBytes.length, true);
    v.setUint16(28, 0, true);
    h.set(nameBytes, 30);
    this.central.push({ name: nameBytes, crc, size: data.length, offset: this.offset });
    await this.sink.write(h);
    await this.sink.write(data);
    this.offset += h.length + data.length;
  }

  async finish(): Promise<void> {
    if (this.central.length > 0xfffe) throw new ZipError('too many entries');
    const cdStart = this.offset;
    let cdSize = 0;
    for (const r of this.central) {
      const h = new Uint8Array(46 + r.name.length);
      const v = new DataView(h.buffer);
      v.setUint32(0, SIG_CENTRAL, true);
      v.setUint16(4, 20, true);
      v.setUint16(6, 20, true);
      v.setUint16(8, FLAG_UTF8, true);
      v.setUint16(10, 0, true);
      v.setUint16(12, DOS_TIME, true);
      v.setUint16(14, DOS_DATE, true);
      v.setUint32(16, r.crc, true);
      v.setUint32(20, r.size, true);
      v.setUint32(24, r.size, true);
      v.setUint16(28, r.name.length, true);
      v.setUint32(42, r.offset, true);
      h.set(r.name, 46);
      await this.sink.write(h);
      cdSize += h.length;
    }
    const e = new Uint8Array(22);
    const v = new DataView(e.buffer);
    v.setUint32(0, SIG_EOCD, true);
    v.setUint16(8, this.central.length, true);
    v.setUint16(10, this.central.length, true);
    v.setUint32(12, cdSize, true);
    v.setUint32(16, cdStart, true);
    await this.sink.write(e);
    this.offset += cdSize + 22;
  }
}

export type ZipEntry = { name: string; size: number; crc: number; offset: number; method: number };

export class ZipReader {
  private constructor(private src: ByteSource, readonly entries: Map<string, ZipEntry>) {}

  static async open(src: ByteSource): Promise<ZipReader> {
    if (src.size < 22) throw new ZipError('ファイルが小さすぎます（ZIPではありません）');
    const tailLen = Math.min(src.size, 22 + 0xffff);
    const tail = await src.read(src.size - tailLen, tailLen);
    const tv = new DataView(tail.buffer, tail.byteOffset, tail.byteLength);
    let eocd = -1;
    for (let i = tail.length - 22; i >= 0; i--) {
      if (tv.getUint32(i, true) === SIG_EOCD) {
        eocd = i;
        break;
      }
    }
    if (eocd < 0) throw new ZipError('ZIPの終端情報が見つかりません（ファイルが壊れている可能性）');
    const count = tv.getUint16(eocd + 10, true);
    const cdSize = tv.getUint32(eocd + 12, true);
    const cdOffset = tv.getUint32(eocd + 16, true);
    if (cdOffset + cdSize > src.size) throw new ZipError('ZIPの目次が壊れています');
    const cd = await src.read(cdOffset, cdSize);
    const v = new DataView(cd.buffer, cd.byteOffset, cd.byteLength);
    const entries = new Map<string, ZipEntry>();
    let p = 0;
    for (let i = 0; i < count; i++) {
      if (p + 46 > cd.length || v.getUint32(p, true) !== SIG_CENTRAL) throw new ZipError('ZIPの目次が壊れています');
      const method = v.getUint16(p + 10, true);
      const crc = v.getUint32(p + 16, true);
      const compSize = v.getUint32(p + 20, true);
      const size = v.getUint32(p + 24, true);
      const nameLen = v.getUint16(p + 28, true);
      const extraLen = v.getUint16(p + 30, true);
      const commentLen = v.getUint16(p + 32, true);
      const offset = v.getUint32(p + 42, true);
      if (p + 46 + nameLen > cd.length) throw new ZipError('ZIPの目次が壊れています');
      const name = utf8Decode(cd.subarray(p + 46, p + 46 + nameLen));
      if (method !== 0 || compSize !== size) throw new ZipError(`未対応の圧縮形式です: ${name}`);
      entries.set(name, { name, size, crc, offset, method });
      p += 46 + nameLen + extraLen + commentLen;
    }
    return new ZipReader(src, entries);
  }

  has(name: string): boolean {
    return this.entries.has(name);
  }

  /** エントリを読み出し CRC32 を検証する */
  async read(name: string): Promise<Uint8Array> {
    const e = this.entries.get(name);
    if (!e) throw new ZipError(`ファイルが見つかりません: ${name}`);
    const h = await this.src.read(e.offset, 30);
    const v = new DataView(h.buffer, h.byteOffset, h.byteLength);
    if (h.length < 30 || v.getUint32(0, true) !== SIG_LOCAL) throw new ZipError(`データが壊れています: ${name}`);
    const nameLen = v.getUint16(26, true);
    const extraLen = v.getUint16(28, true);
    const start = e.offset + 30 + nameLen + extraLen;
    if (start + e.size > this.src.size) throw new ZipError(`データが途中で切れています: ${name}`);
    const data = await this.src.read(start, e.size);
    if (data.length !== e.size || crc32(data) !== e.crc) throw new ZipError(`データが壊れています（CRC不一致）: ${name}`);
    return data;
  }
}

/** テスト・小さなデータ用のメモリ実装 */
export class MemorySink implements ByteSink {
  chunks: Uint8Array[] = [];
  async write(b: Uint8Array) {
    this.chunks.push(b.slice());
  }
  bytes(): Uint8Array {
    const n = this.chunks.reduce((a, c) => a + c.length, 0);
    const out = new Uint8Array(n);
    let o = 0;
    for (const c of this.chunks) {
      out.set(c, o);
      o += c.length;
    }
    return out;
  }
}

export class MemorySource implements ByteSource {
  constructor(private data: Uint8Array) {}
  get size() {
    return this.data.length;
  }
  async read(offset: number, length: number) {
    return this.data.slice(offset, offset + length);
  }
}
