/** Copied unchanged in logic from correm-platform backend/shared/tar.ts (29520ab): the archive format the suite checks. */
import { createHash } from 'crypto';
import { createReadStream, statSync } from 'fs';
import { once } from 'events';
import type { Writable } from 'stream';

/**
 * A minimal streaming tar (POSIX ustar) writer and reader, enough for an organisation's export: regular files only,
 * names up to 255 bytes (100 + a 155-byte prefix), sizes up to 8 GiB. Readable by GNU tar, bsdtar and `tarEntries`.
 * Nothing is held in memory beyond one chunk, so large files (videos) stream straight through.
 */
const BLOCK = 512;
const MAX_SIZE = 0o77777777777;

function header(name: string, size: number, mtimeMs: number): Buffer {
  if (!Number.isSafeInteger(size) || size < 0 || size > MAX_SIZE) throw new Error(`${name}: size ${size} cannot be stored`);
  if (!name || name.startsWith('/') || name.split('/').includes('..')) throw new Error(`Unsafe name in archive: ${name}`);
  let prefix = '', base = name;
  if (Buffer.byteLength(name) > 100) {
    const cut = name.lastIndexOf('/', name.length - 2);
    prefix = name.slice(0, cut); base = name.slice(cut + 1);
    while (Buffer.byteLength(base) > 100 || Buffer.byteLength(prefix) > 155) {
      const c = prefix.lastIndexOf('/');
      if (c < 0 || Buffer.byteLength(base) > 100) throw new Error(`Name too long for the archive: ${name}`);
      base = `${prefix.slice(c + 1)}/${base}`; prefix = prefix.slice(0, c);
    }
  }
  const h = Buffer.alloc(BLOCK);
  h.write(base, 0, 100, 'utf8');
  h.write('0000600\0', 100);
  h.write('0000000\0', 108);
  h.write('0000000\0', 116);
  h.write(`${size.toString(8).padStart(11, '0')}\0`, 124);
  h.write(`${Math.max(0, Math.floor(mtimeMs / 1000)).toString(8).padStart(11, '0')}\0`, 136);
  h.write('        ', 148);
  h.write('0', 156);
  h.write('ustar\0', 257);
  h.write('00', 263);
  h.write(prefix, 345, 155, 'utf8');
  let sum = 0;
  for (const b of h) sum += b;
  h.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148);
  return h;
}

export interface TarItem { name: string; size: number; sha256: string }

/**
 * Writes entries to `out` (honouring back-pressure); `end()` writes the closing blocks but does not end `out`.
 * `written` lists every entry so far with its sha256 (for a manifest written last).
 */
export function tarWriter(out: Writable) {
  const written: TarItem[] = [];
  const put = async (b: Uint8Array) => { if (b.length && !out.write(b)) await once(out, 'drain'); };
  const pad = (size: number) => put(Buffer.alloc((BLOCK - (size % BLOCK)) % BLOCK));
  /** Any byte source of a known size; a source that gives more or fewer bytes fails the archive. */
  const stream = async (name: string, size: number, body: AsyncIterable<Uint8Array> | Iterable<Uint8Array>) => {
    await put(header(name, size, Date.now()));
    const hash = createHash('sha256');
    let n = 0;
    for await (const chunk of body) {
      n += chunk.length;
      if (n > size) throw new Error(`${name}: more bytes than its size ${size}`);
      hash.update(chunk);
      await put(chunk);
    }
    if (n !== size) throw new Error(`${name}: ${n} bytes instead of ${size} (did it change while it was copied?)`);
    await pad(size);
    const item = { name, size, sha256: hash.digest('hex') };
    written.push(item);
    return item;
  };
  return {
    buffer: (name: string, data: Buffer) => stream(name, data.length, [data]),
    file: (name: string, path: string) => stream(name, statSync(path).size, createReadStream(path)),
    stream,
    written,
    end: () => put(Buffer.alloc(BLOCK * 2)),
  };
}

export interface TarEntry { name: string; size: number; body: AsyncIterable<Buffer> }

/**
 * Reads entries one by one. Each entry's `body` must be read (or abandoned) before asking for the next; an entry whose
 * body was not read is skipped. Checksums are verified; a cut-off archive throws.
 */
export async function* tarEntries(source: AsyncIterable<Uint8Array> | Iterable<Uint8Array>): AsyncGenerator<TarEntry> {
  const it: AsyncIterator<Uint8Array> | Iterator<Uint8Array> = Symbol.asyncIterator in source ? source[Symbol.asyncIterator]() : source[Symbol.iterator]();
  let buf = Buffer.alloc(0), done = false;
  const fill = async (n: number) => {
    while (buf.length < n && !done) {
      const r = await it.next();
      if (r.done) done = true; else buf = buf.length ? Buffer.concat([buf, Buffer.from(r.value)]) : Buffer.from(r.value);
    }
    return buf.length >= n;
  };
  const take = (n: number) => { const b = buf.subarray(0, n); buf = buf.subarray(n); return b; };
  const str = (b: Buffer, at: number, len: number) => { const s = b.subarray(at, at + len); const z = s.indexOf(0); return s.subarray(0, z < 0 ? len : z).toString('utf8'); };
  for (;;) {
    if (!(await fill(BLOCK))) throw new Error('The archive ends early');
    const h = Buffer.from(take(BLOCK));
    if (h.every((b) => b === 0)) return;
    const want = parseInt(str(h, 148, 8).trim(), 8);
    let sum = 0;
    for (let i = 0; i < BLOCK; i++) sum += i >= 148 && i < 156 ? 32 : h[i]!;
    if (sum !== want) throw new Error('The archive is damaged (bad header checksum)');
    const prefix = str(h, 345, 155), base = str(h, 0, 100), type = str(h, 156, 1) || '0';
    const name = prefix ? `${prefix}/${base}` : base;
    const size = parseInt(str(h, 124, 12).trim() || '0', 8);
    let left = size;
    const body = (async function* () {
      while (left > 0) {
        if (!buf.length && !(await fill(1))) throw new Error(`The archive ends inside ${name}`);
        const b = take(Math.min(left, buf.length));
        left -= b.length;
        yield Buffer.from(b);
      }
    })();
    if (type === '0' || type === '\0') yield { name, size, body };
    while (left > 0) { if (!buf.length && !(await fill(1))) throw new Error(`The archive ends inside ${name}`); left -= take(Math.min(left, buf.length)).length; }
    const padding = (BLOCK - (size % BLOCK)) % BLOCK;
    if (!(await fill(padding))) throw new Error('The archive ends early');
    take(padding);
  }
}
