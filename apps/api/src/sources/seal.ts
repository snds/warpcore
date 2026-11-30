import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * AES-256-GCM, keyed by SOURCES_KEY. Each sealed key is bound to its owner and row, so a sealed value copied to
 * another row, or another person's, won't open. A database dump alone opens nothing.
 */
export type Sealer = { seal(plain: string, binding: string): Uint8Array; open(sealed: Uint8Array, binding: string): string };

const IV = 12;
const TAG = 16;

/** `key` is 32 bytes, base64. Never quoted in an error, since it's a secret. */
export function createSealer(key: string): Sealer {
  const secret = Buffer.from(key, "base64");
  if (secret.length !== 32) throw new Error("SOURCES_KEY must be 32 bytes, base64");
  return {
    seal(plain, binding) {
      const iv = randomBytes(IV);
      const cipher = createCipheriv("aes-256-gcm", secret, iv);
      cipher.setAAD(Buffer.from(binding, "utf8"));
      const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
      return new Uint8Array(Buffer.concat([iv, cipher.getAuthTag(), body]));
    },
    open(sealed, binding) {
      const all = Buffer.from(sealed);
      // A value too short to hold a whole tag is refused outright, and the tag length is pinned:
      // a truncated tag would make forging a sealed value far easier.
      if (all.length < IV + TAG) throw new Error("sealed value is too short");
      const decipher = createDecipheriv("aes-256-gcm", secret, all.subarray(0, IV), { authTagLength: TAG });
      decipher.setAAD(Buffer.from(binding, "utf8"));
      decipher.setAuthTag(all.subarray(IV, IV + TAG));
      return Buffer.concat([decipher.update(all.subarray(IV + TAG)), decipher.final()]).toString("utf8");
    },
  };
}
