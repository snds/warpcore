import { createCipheriv, createECDH, hkdfSync, randomBytes } from "node:crypto";
import { exportJWK, generateKeyPair, importJWK, SignJWT, type JWK } from "jose";

/**
 * Web Push, as browsers take it: the words are encrypted for one device (RFC 8291, aes128gcm), and the request is
 * signed so the push service knows it's the server the person allowed (RFC 8292, VAPID). Apple, Google, Mozilla and
 * Microsoft carry it and can't read it.
 */
export type DeviceKeys = { p256dh: string; auth: string };

const bytes = (text: string) => Buffer.from(text, "base64url");
const derive = (secret: Uint8Array, salt: Uint8Array, info: string | Uint8Array, length: number) => Buffer.from(hkdfSync("sha256", secret, salt, typeof info === "string" ? Buffer.from(info, "latin1") : info, length));
const RECORD = 4096;

/** `fixed` is the RFC's own example, for its test. */
export function encrypt(words: string, device: DeviceKeys, fixed?: { salt: Buffer; privateKey: Buffer }): Buffer {
  const salt = fixed?.salt ?? randomBytes(16);
  const own = createECDH("prime256v1");
  if (fixed) own.setPrivateKey(fixed.privateKey);
  else own.generateKeys();
  const theirs = bytes(device.p256dh);
  const mine = own.getPublicKey();
  const secret = derive(own.computeSecret(theirs), bytes(device.auth), Buffer.concat([Buffer.from("WebPush: info\0", "latin1"), theirs, mine]), 32);
  const cipher = createCipheriv("aes-128-gcm", derive(secret, salt, "Content-Encoding: aes128gcm\0", 16), derive(secret, salt, "Content-Encoding: nonce\0", 12));
  // One record, and the 2 that says it's the last.
  const body = Buffer.concat([cipher.update(Buffer.concat([Buffer.from(words, "utf8"), Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const size = Buffer.alloc(4);
  size.writeUInt32BE(RECORD);
  return Buffer.concat([salt, size, Buffer.from([mine.length]), mine, body]);
}

/** The server's own signing key, made once. Its public half is what a browser is asked to allow. */
export type SigningKey = { privateJwk: JWK; publicKey: string };

export async function makeSigningKey(): Promise<SigningKey> {
  const { privateKey } = await generateKeyPair("ES256", { extractable: true });
  const privateJwk = await exportJWK(privateKey);
  return { privateJwk, publicKey: Buffer.concat([Buffer.from([4]), bytes(privateJwk.x!), bytes(privateJwk.y!)]).toString("base64url") };
}

/** Who a push service would write to about this server. A public page, so no one's address goes with a notification. */
const ABOUT = "https://github.com/snds/warpcore";

export async function authorization(endpoint: string, key: SigningKey, now = Date.now()): Promise<string> {
  const token = await new SignJWT({}).setProtectedHeader({ typ: "JWT", alg: "ES256" }).setAudience(new URL(endpoint).origin).setSubject(ABOUT).setExpirationTime(Math.floor(now / 1000) + 12 * 3600).sign(await importJWK(key.privateJwk, "ES256"));
  return `vapid t=${token}, k=${key.publicKey}`;
}

/** The browsers' own push services. A device names where its notifications go, and the server posts nowhere else. */
const SERVICES = [/^([a-z0-9-]+\.)*push\.apple\.com$/, /^fcm\.googleapis\.com$/, /^([a-z0-9-]+\.)*push\.services\.mozilla\.com$/, /^([a-z0-9-]+\.)*notify\.windows\.com$/];

export function isPushService(endpoint: string): boolean {
  try {
    const url = new URL(endpoint);
    return url.protocol === "https:" && url.port === "" && !url.username && !url.password && SERVICES.some((it) => it.test(url.hostname));
  } catch {
    return false;
  }
}
