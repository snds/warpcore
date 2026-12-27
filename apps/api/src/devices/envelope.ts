import { createCipheriv, createDecipheriv, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync, randomBytes, type KeyObject } from "node:crypto";

/**
 * How a sign-in travels from a Warpcore server, through the person's browser, to the desktop app that asked: closed to
 * all but the app that made the key (X25519, then AES-256-GCM), and bound to that one ask. So the address it rides in
 * can sit in a browser's history and open nothing.
 */
export type DeviceKey = { publicKey: string; privateKey: KeyObject };

const IV = 12;
const TAG = 16;
const RAW_KEY = 32;

const raw = (key: KeyObject) => key.export({ format: "jwk" }).x!;
const publicFrom = (x: string) => {
  if (Buffer.from(x, "base64url").length !== RAW_KEY) throw new Error("not a key");
  return createPublicKey({ key: { kty: "OKP", crv: "X25519", x }, format: "jwk" });
};
const secretOf = (privateKey: KeyObject, publicKey: string, state: string) =>
  Buffer.from(hkdfSync("sha256", diffieHellman({ privateKey, publicKey: publicFrom(publicKey) }), Buffer.from(state), "warpcore connect", 32));

export function makeDeviceKey(): DeviceKey {
  const { publicKey, privateKey } = generateKeyPairSync("x25519");
  return { publicKey: raw(publicKey), privateKey };
}

export function sealFor(publicKey: string, state: string, plain: string): string {
  const once = makeDeviceKey();
  const iv = randomBytes(IV);
  const cipher = createCipheriv("aes-256-gcm", secretOf(once.privateKey, publicKey, state), iv);
  const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return Buffer.concat([Buffer.from(once.publicKey, "base64url"), iv, cipher.getAuthTag(), body]).toString("base64url");
}

export function openWith(key: DeviceKey, state: string, sealed: string): string {
  const all = Buffer.from(sealed, "base64url");
  if (all.length < RAW_KEY + IV + TAG) throw new Error("sealed value is too short");
  const [from, iv, tag, body] = [all.subarray(0, RAW_KEY), all.subarray(RAW_KEY, RAW_KEY + IV), all.subarray(RAW_KEY + IV, RAW_KEY + IV + TAG), all.subarray(RAW_KEY + IV + TAG)];
  const decipher = createDecipheriv("aes-256-gcm", secretOf(key.privateKey, from.toString("base64url"), state), iv, { authTagLength: TAG });
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(body), decipher.final()]).toString("utf8");
}
