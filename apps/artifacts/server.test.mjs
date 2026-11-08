import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { contentSecurityPolicy, createHost, parseOrigins, runnerPage } from "./server.mjs";

const APP = "https://warpcore.example.com";

describe("origins", () => {
  it("takes exact origins only", () => {
    assert.deepEqual(parseOrigins(` ${APP}, http://127.0.0.1:5191 `), [APP, "http://127.0.0.1:5191"]);
    for (const bad of ["", "*", "https://*.example.com", `${APP}/`, `${APP}/path`, "javascript:alert(1)", "warpcore.example.com", `${APP} https://x.test`]) {
      assert.throws(() => parseOrigins(bad), undefined, bad);
    }
  });
});

describe("policy", () => {
  const csp = contentSecurityPolicy([APP]);
  const directive = (name) => csp.split("; ").find((d) => d.startsWith(`${name} `));

  it("sandboxes the page even when it's opened directly", () => {
    assert.equal(directive("sandbox"), "sandbox allow-scripts");
  });

  it("fetches nothing from anywhere", () => {
    assert.equal(directive("default-src"), "default-src 'none'");
    assert.equal(directive("connect-src"), "connect-src 'none'");
    assert.equal(directive("form-action"), "form-action 'none'");
    assert.equal(directive("frame-src"), "frame-src 'none'");
    assert.equal(directive("worker-src"), "worker-src 'none'");
    for (const name of ["script-src", "style-src", "img-src", "media-src", "font-src"]) {
      assert.doesNotMatch(directive(name), /https?:|'self'|\*/, name);
    }
  });

  it("can be framed only by the app", () => {
    assert.equal(directive("frame-ancestors"), `frame-ancestors ${APP}`);
  });

  it("puts the allowed origins in the page as data", () => {
    const page = runnerPage(["https://a.test</script><script>alert(1)//"]);
    assert.doesNotMatch(page, /<\/script><script>alert/);
  });
});

describe("server", () => {
  let server;
  let base;
  before(async () => {
    server = createHost({ appOrigins: [APP] });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${server.address().port}`;
  });
  after(() => server.close());

  it("serves the frame with its policy and no cookies", async () => {
    for (const path of ["/", "/frame", "/frame?x=1"]) {
      const response = await fetch(`${base}${path}`, { headers: { cookie: "CF_Authorization=stolen" } });
      assert.equal(response.status, 200, path);
      assert.equal(response.headers.get("content-security-policy"), contentSecurityPolicy([APP]));
      assert.equal(response.headers.get("set-cookie"), null);
      assert.equal(response.headers.get("referrer-policy"), "no-referrer");
      assert.equal(response.headers.get("x-content-type-options"), "nosniff");
      assert.match(response.headers.get("permissions-policy"), /camera=\(\)/);
      const body = await response.text();
      assert.match(body, /warpcore:artifact-ready/);
      assert.doesNotMatch(body, /stolen/);
    }
  });

  it("has nothing else", async () => {
    for (const path of ["/api/sessions", "/a/123", "/../etc/passwd", "/frame/x"]) {
      const response = await fetch(`${base}${path}`);
      assert.equal(response.status, 404, path);
      assert.equal(response.headers.get("set-cookie"), null);
    }
    assert.equal((await fetch(`${base}/frame`, { method: "POST", body: "x" })).status, 405);
    assert.equal((await fetch(`${base}/health`)).status, 200);
  });

  it("answers HEAD without a body", async () => {
    const response = await fetch(`${base}/frame`, { method: "HEAD" });
    assert.equal(response.status, 200);
    assert.equal(await response.text(), "");
  });
});
