import assert from "node:assert/strict";
import { test } from "node:test";
import { buildManifest, compareVersions, needsHands } from "./manifest.mjs";

const digest = (c) => `sha256:${c.repeat(64)}`;
const images = {
  web: `ghcr.io/snds/warpcore-web@${digest("a")}`,
  api: `ghcr.io/snds/warpcore-api@${digest("b")}`,
  sandbox: `ghcr.io/snds/warpcore-sandbox@${digest("c")}`,
};
const commit = "0123456789abcdef0123456789abcdef01234567";
const base = { version: "0.1.0-main.20261109010203", commit, pubDate: "2026-11-09T01:02:03Z", images };

test("versions order as semver, with numeric pre-release fields", () => {
  assert.equal(compareVersions("0.1.0-main.20261107093000", "0.1.0-main.20261107120000"), -1);
  assert.equal(compareVersions("0.1.0-main.9", "0.1.0-main.10"), -1);
  assert.equal(compareVersions("0.1.0-main.1", "0.1.0"), -1);
  assert.equal(compareVersions("0.2.0-main.1", "0.1.9"), 1);
  assert.equal(compareVersions("1.0.0", "1.0.0"), 0);
});

test("only files no image carries need hands", () => {
  for (const p of ["deploy/compose.yaml", "deploy/warpcore.yaml", "deploy/unraid/warpcore-server.xml", "deploy/gateway/aliases.json", "apps/provider-admin/src/x.ts", "apps/ollama-repair/x"]) assert.ok(needsHands(p), p);
  for (const p of ["deploy/Dockerfile", "deploy/nginx.conf", "deploy/updates.md", "deploy/release/manifest.mjs", "apps/api/src/app.ts", "apps/web/index.html", "deploy/backup/backup.sh", "deploy/server/app.toml", "deploy/archive/host-helper/allow-list.toml", "apps/artifacts/server.mjs"]) assert.ok(!needsHands(p), p);
});

test("names every image by digest, and carries the last by-hand build forward", () => {
  const previous = { version: "0.1.0-main.20261108010203", commit: "f".repeat(40), byHandAt: "0.1.0-main.20261101000000" };
  const { manifest } = buildManifest({ ...base, previous, changed: ["apps/api/src/app.ts"] });
  assert.equal(manifest.byHand, false);
  assert.equal(manifest.byHandAt, "0.1.0-main.20261101000000");
  assert.deepEqual(manifest.images.api, { repository: "ghcr.io/snds/warpcore-api", digest: digest("b") });
  const again = buildManifest({ ...base, previous, changed: ["deploy/compose.yaml"] }).manifest;
  assert.equal(again.byHand, true);
  assert.equal(again.byHandAt, base.version);
});

test("the first build, or one whose changes can't be known, is by hand", () => {
  assert.equal(buildManifest({ ...base, previous: null, changed: null }).manifest.byHand, true);
});

test("never goes back, and a rerun publishes nothing", () => {
  assert.equal(buildManifest({ ...base, previous: { version: base.version, commit }, changed: [] }).skip, "already");
  assert.equal(buildManifest({ ...base, previous: { version: "0.1.0-main.20261110000000", commit: "e".repeat(40) }, changed: [] }).skip, "older");
});

test("refuses a missing digest or a version off the main channel", () => {
  assert.throws(() => buildManifest({ ...base, images: { ...images, sandbox: "ghcr.io/snds/warpcore-sandbox:main" }, previous: null, changed: [] }), /sandbox/);
  assert.throws(() => buildManifest({ ...base, version: "0.1.0", previous: null, changed: [] }), /main/);
});
