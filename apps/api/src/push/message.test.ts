import { createECDH } from "node:crypto";
import { decodeProtectedHeader, importJWK, jwtVerify } from "jose";
import { describe, expect, it } from "vitest";
import { authorization, encrypt, isPushService, makeSigningKey } from "./message";

describe("a push message", () => {
  it("is encrypted as RFC 8291's own example", () => {
    const device = { p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4", auth: "BTBZMqHH6r4Tts7J_aSIgg" };
    const fixed = { salt: Buffer.from("DGv6ra1nlYgDCS1FRnbzlw", "base64url"), privateKey: Buffer.from("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw", "base64url") };
    expect(encrypt("When I grow up, I want to be a watermelon", device, fixed).toString("base64url")).toBe(
      "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
    );
  });

  it("never encrypts the same words the same way twice", () => {
    const ecdh = createECDH("prime256v1");
    const device = { p256dh: ecdh.generateKeys("base64url"), auth: Buffer.alloc(16, 1).toString("base64url") };
    expect(encrypt("hi", device).equals(encrypt("hi", device))).toBe(false);
  });

  it("is signed for the one push service it goes to", async () => {
    const key = await makeSigningKey();
    const said = await authorization("https://web.push.apple.com/abc", key);
    const [, token, shown] = /^vapid t=(\S+), k=(\S+)$/.exec(said)!;
    expect(shown).toBe(key.publicKey);
    expect(Buffer.from(key.publicKey, "base64url")).toHaveLength(65);
    const { d: _, ...open } = key.privateJwk;
    expect(decodeProtectedHeader(token!)).toMatchObject({ alg: "ES256" });
    expect((await jwtVerify(token!, await importJWK(open, "ES256"))).payload.aud).toBe("https://web.push.apple.com");
  });

  it("goes only to a browser's own push service", () => {
    for (const ok of ["https://web.push.apple.com/x", "https://fcm.googleapis.com/fcm/send/x", "https://updates.push.services.mozilla.com/wpush/v2/x", "https://db5p.notify.windows.com/w/?token=x"]) expect(isPushService(ok)).toBe(true);
    for (const no of ["http://web.push.apple.com/x", "https://10.0.0.1/x", "https://push.apple.com.evil.test/x", "https://evilpush.apple.com/x", "https://a@fcm.googleapis.com/x", "https://fcm.googleapis.com:8443/x", "nonsense"]) expect(isPushService(no)).toBe(false);
  });
});
