import { open } from "node:fs/promises";
import { inflateRawSync } from "node:zlib";

/**
 * Just enough of ZIP to read an export file (claude.ai, ChatGPT, Google Takeout): the central directory, then
 * each entry asked for, stored or deflated. ZIP64 sizes are read too, since a long history passes 4 GB less often
 * than you'd think but a Takeout can. No writing, no encryption: an export is neither.
 */
export type ZipEntry = { name: string; size: number; compressed: number; method: number; offset: number };

export class NotAZip extends Error {
  override name = "NotAZip";
}

/** The largest single entry read into memory: an export's JSON can be big, but not this big. */
export const MAX_ENTRY_BYTES = 1024 * 1024 * 1024;

export async function openZip(path: string) {
  const file = await open(path, "r");
  const { size } = await file.stat();
  const read = async (at: number, length: number) => {
    const buf = Buffer.alloc(length);
    await file.read(buf, 0, length, at);
    return buf;
  };

  // The end of central directory record is in the last 64 KB (its comment can be up to 65,535 bytes).
  const tailLength = Math.min(size, 65_557);
  const tail = await read(size - tailLength, tailLength);
  let eocd = -1;
  for (let i = tail.length - 22; i >= 0; i--) {
    if (tail.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd === -1) {
    await file.close();
    throw new NotAZip("no end of central directory");
  }
  let count = tail.readUInt16LE(eocd + 10);
  let dirSize = tail.readUInt32LE(eocd + 12);
  let dirOffset = tail.readUInt32LE(eocd + 16);
  // ZIP64: the locator sits just before the end record and points at the real one.
  if (dirOffset === 0xffffffff || count === 0xffff) {
    const loc = eocd - 20;
    if (loc >= 0 && tail.readUInt32LE(loc) === 0x07064b50) {
      const rec = await read(Number(tail.readBigUInt64LE(loc + 8)), 56);
      count = Number(rec.readBigUInt64LE(32));
      dirSize = Number(rec.readBigUInt64LE(40));
      dirOffset = Number(rec.readBigUInt64LE(48));
    }
  }
  const dir = await read(dirOffset, dirSize);
  const entries: ZipEntry[] = [];
  for (let at = 0, n = 0; n < count && at + 46 <= dir.length; n++) {
    if (dir.readUInt32LE(at) !== 0x02014b50) break;
    const method = dir.readUInt16LE(at + 10);
    let compressed = dir.readUInt32LE(at + 20);
    let length = dir.readUInt32LE(at + 24);
    const nameLength = dir.readUInt16LE(at + 28);
    const extraLength = dir.readUInt16LE(at + 30);
    const commentLength = dir.readUInt16LE(at + 32);
    let offset = dir.readUInt32LE(at + 42);
    const name = dir.toString("utf8", at + 46, at + 46 + nameLength);
    // ZIP64 extra field: only the fields that overflowed are there, in this order.
    let x = at + 46 + nameLength;
    const xEnd = x + extraLength;
    while (x + 4 <= xEnd) {
      const id = dir.readUInt16LE(x);
      const len = dir.readUInt16LE(x + 2);
      if (id === 0x0001) {
        let p = x + 4;
        if (length === 0xffffffff) (length = Number(dir.readBigUInt64LE(p))), (p += 8);
        if (compressed === 0xffffffff) (compressed = Number(dir.readBigUInt64LE(p))), (p += 8);
        if (offset === 0xffffffff) offset = Number(dir.readBigUInt64LE(p));
      }
      x += 4 + len;
    }
    if (!name.endsWith("/")) entries.push({ name, size: length, compressed, method, offset });
    at += 46 + nameLength + extraLength + commentLength;
  }

  return {
    entries,
    async read(entry: ZipEntry): Promise<Buffer> {
      if (entry.size > MAX_ENTRY_BYTES) throw new NotAZip(`${entry.name} is too big to read`);
      const head = await read(entry.offset, 30);
      if (head.readUInt32LE(0) !== 0x04034b50) throw new NotAZip(`bad entry ${entry.name}`);
      const start = entry.offset + 30 + head.readUInt16LE(26) + head.readUInt16LE(28);
      const raw = await read(start, entry.compressed);
      if (entry.method === 0) return raw;
      if (entry.method === 8) return inflateRawSync(raw, { maxOutputLength: MAX_ENTRY_BYTES });
      throw new NotAZip(`${entry.name} uses compression ${entry.method}`);
    },
    close: () => file.close(),
  };
}
export type Zip = Awaited<ReturnType<typeof openZip>>;
