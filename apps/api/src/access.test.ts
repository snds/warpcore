import { beforeAll, describe, expect, it } from "vitest";
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from "jose";
import { createApp } from "./app";
import { ACCESS_HEADER, createAccessVerifier } from "./access";
import { loadConfig } from "./config";
import type { SessionStore } from "./sessions/store";

const team = "example";
const aud = "test-aud";
const issuer = `https://${team}.cloudflareaccess.com`;

let goodKey: CryptoKey;
let otherKey: CryptoKey;
let app: ReturnType<typeof createApp>;

async function token(key: CryptoKey, claims: Record<string, unknown> = {}, opts: { aud?: string; iss?: string; exp?: string } = {}) {
  return new SignJWT({ email: "sean@example.com", ...claims })
    .setProtectedHeader({ alg: "RS256", kid: "k1" })
    .setSubject("user-1")
    .setIssuer(opts.iss ?? issuer)
    .setAudience(opts.aud ?? aud)
    .setIssuedAt()
    .setExpirationTime(opts.exp ?? "5m")
    .sign(key);
}

beforeAll(async () => {
  const good = await generateKeyPair("RS256");
  const other = await generateKeyPair("RS256");
  goodKey = good.privateKey;
  otherKey = other.privateKey;
  const jwk = { ...(await exportJWK(good.publicKey)), kid: "k1", alg: "RS256" };
  const verify = createAccessVerifier({ team, aud, keys: createLocalJWKSet({ keys: [jwk] }) });
  app = createApp({ verify }, {} as SessionStore);
});

const me = (headers: Record<string, string> = {}) => app.request("/api/me", { headers });

describe("Access check", () => {
  it("keeps health open", async () => {
    const res = await app.request("/api/health");
    expect(res.status).toBe(200);
  });

  it("rejects a request with no token", async () => {
    expect((await me()).status).toBe(401);
  });

  it("rejects a token signed by someone else", async () => {
    expect((await me({ [ACCESS_HEADER]: await token(otherKey) })).status).toBe(401);
  });

  it("rejects the wrong audience", async () => {
    expect((await me({ [ACCESS_HEADER]: await token(goodKey, {}, { aud: "other-app" }) })).status).toBe(401);
  });

  it("rejects a token with no expiry", async () => {
    const forever = await new SignJWT({ email: "sean@example.com" })
      .setProtectedHeader({ alg: "RS256", kid: "k1" })
      .setSubject("user-1")
      .setIssuer(issuer)
      .setAudience(aud)
      .sign(goodKey);
    expect((await me({ [ACCESS_HEADER]: forever })).status).toBe(401);
  });

  it("rejects a token signed with any algorithm but RS256", async () => {
    // An RSA key set whose keys don't name their algorithm, as some don't: only the pin stops PS256 here.
    const pair = await generateKeyPair("PS256");
    const bare = { ...(await exportJWK(pair.publicKey)), kid: "k2" };
    const verify = createAccessVerifier({ team, aud, keys: createLocalJWKSet({ keys: [bare] }) });
    const pss = await new SignJWT({ email: "sean@example.com" })
      .setProtectedHeader({ alg: "PS256", kid: "k2" })
      .setSubject("user-1")
      .setIssuer(issuer)
      .setAudience(aud)
      .setExpirationTime("5m")
      .sign(pair.privateKey);
    await expect(verify(pss)).rejects.toThrow();
  });

  it("rejects the wrong issuer", async () => {
    expect((await me({ [ACCESS_HEADER]: await token(goodKey, {}, { iss: "https://evil.cloudflareaccess.com" }) })).status).toBe(401);
  });

  it("rejects an expired token", async () => {
    expect((await me({ [ACCESS_HEADER]: await token(goodKey, {}, { exp: "-1m" }) })).status).toBe(401);
  });

  it("rejects garbage", async () => {
    expect((await me({ [ACCESS_HEADER]: "not-a-jwt" })).status).toBe(401);
  });

  it("accepts a valid token and returns the viewer", async () => {
    const res = await me({ [ACCESS_HEADER]: await token(goodKey) });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ identity: { email: "sean@example.com", sub: "user-1" } });
  });

  it("protects unknown routes too", async () => {
    expect((await app.request("/api/anything")).status).toBe(401);
  });
});

describe("config", () => {
  it("refuses to start without Access settings", () => {
    expect(() => loadConfig({ DATABASE_URL: "postgres://x" })).toThrow(/CF_ACCESS/);
  });

  it("refuses to start without a database", () => {
    expect(() => loadConfig({ WARPCORE_DEV_NO_AUTH: "1" })).toThrow(/DATABASE_URL/);
  });

  it("refuses dev mode on a non-loopback host", () => {
    expect(() => loadConfig({ WARPCORE_DEV_NO_AUTH: "1", HOST: "0.0.0.0", DATABASE_URL: "postgres://x" })).toThrow();
  });

  it("allows dev mode on localhost", () => {
    expect(loadConfig({ WARPCORE_DEV_NO_AUTH: "1", DATABASE_URL: "postgres://x" }).access).toEqual({ devNoAuth: true });
  });
});
