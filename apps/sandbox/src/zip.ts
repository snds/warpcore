import { open } from "node:fs/promises";
import { inflateRawSync } from "node:zlib";

const END = 0x06054b50;
const END64 = 0x06064b50;
const LOCATOR64 = 0x07064b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;
const MAX_ENTRY = 16 * 1024 * 1024;

/**
 * Reads the entries of a zip on disk that `wanted` picks, one at a time, so a large archive never has to fit in
 * memory. Handles Zip64, since OSV's npm export holds over 200,000 entries. Returns how many it read.
 */
export async function readZip(file: string, wanted: (name: string) => boolean, each: (name: string, data: Buffer) => void): Promise<number> {
  const handle = await open(file, "r");
  const read = async (length: number, position: number) => {
    const buffer = Buffer.alloc(length);
    if (length) {
      const { bytesRead } = await handle.read(buffer, 0, length, position);
      if (bytesRead !== length) throw new Error("zip ends early");
    }
    return buffer;
  };
  try {
    const { size } = await handle.stat();
    const tailLength = Math.min(size, 22 + 0xffff + 20);
    const tail = await read(tailLength, size - tailLength);
    let end = -1;
    for (let at = tailLength - 22; at >= 0; at--) {
      if (tail.readUInt32LE(at) === END) {
        end = at;
        break;
      }
    }
    if (end < 0) throw new Error("not a zip");
    let count = tail.readUInt16LE(end + 10);
    let directorySize = tail.readUInt32LE(end + 12);
    let directoryAt = tail.readUInt32LE(end + 16);
    if (count === 0xffff || directorySize === 0xffffffff || directoryAt === 0xffffffff) {
      const locator = end - 20;
      if (locator < 0 || tail.readUInt32LE(locator) !== LOCATOR64) throw new Error("zip64 locator missing");
      const record = await read(56, Number(tail.readBigUInt64LE(locator + 8)));
      if (record.readUInt32LE(0) !== END64) throw new Error("zip64 record missing");
      count = Number(record.readBigUInt64LE(32));
      directorySize = Number(record.readBigUInt64LE(40));
      directoryAt = Number(record.readBigUInt64LE(48));
    }

    const directory = await read(directorySize, directoryAt);
    let at = 0;
    let taken = 0;
    for (let i = 0; i < count; i++) {
      if (directory.readUInt32LE(at) !== CENTRAL) throw new Error("bad zip directory");
      const method = directory.readUInt16LE(at + 10);
      let compressed = directory.readUInt32LE(at + 20);
      let uncompressed = directory.readUInt32LE(at + 24);
      const nameLength = directory.readUInt16LE(at + 28);
      const extraLength = directory.readUInt16LE(at + 30);
      const commentLength = directory.readUInt16LE(at + 32);
      let local = directory.readUInt32LE(at + 42);
      const name = directory.toString("utf8", at + 46, at + 46 + nameLength);
      // Zip64 keeps large values in an extra field, in this order, each only when its short form is full.
      for (let extra = at + 46 + nameLength; extra + 4 <= at + 46 + nameLength + extraLength; ) {
        const id = directory.readUInt16LE(extra);
        const length = directory.readUInt16LE(extra + 2);
        if (id === 1) {
          let value = extra + 4;
          const next = () => {
            const n = Number(directory.readBigUInt64LE(value));
            value += 8;
            return n;
          };
          if (uncompressed === 0xffffffff) uncompressed = next();
          if (compressed === 0xffffffff) compressed = next();
          if (local === 0xffffffff) local = next();
        }
        extra += 4 + length;
      }
      at += 46 + nameLength + extraLength + commentLength;
      if (!wanted(name)) continue;
      if (uncompressed > MAX_ENTRY || compressed > MAX_ENTRY) throw new Error(`zip entry too large: ${name}`);

      const header = await read(30, local);
      if (header.readUInt32LE(0) !== LOCAL) throw new Error("bad zip entry");
      const raw = await read(compressed, local + 30 + header.readUInt16LE(26) + header.readUInt16LE(28));
      if (method === 0) each(name, raw);
      else if (method === 8) each(name, inflateRawSync(raw, { maxOutputLength: MAX_ENTRY }));
      else throw new Error(`unsupported zip method ${method}`);
      taken++;
    }
    return taken;
  } finally {
    await handle.close();
  }
}
