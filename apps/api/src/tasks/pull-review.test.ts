import { describe, expect, it } from "vitest";
import { ownedBy, readCodeOwners } from "./code-owners";
import { createPullReviews } from "./pull-review";

const OWNERS = `# Protected places. Everything else merges when its checks pass.
# In this file the last match wins.

# Security checks
/.github/ @ana
AGENTS.md @ana

# Packages
package.json @ana @org/team
/deploy/ @ana
/deploy/*.md
/deploy/synapse-rev
`;

describe("CODEOWNERS", () => {
  const group = (path: string) => ownedBy(readCodeOwners(OWNERS), path)?.group ?? null;
  it("lets the last match decide, and takes a path with no owner back out", () => {
    expect([".github/workflows/ci.yml", "AGENTS.md", "apps/web/AGENTS.md", "apps/web/package.json", "deploy/Dockerfile", "deploy/host/update.sh"].map(group)).toEqual(["Security checks", "Security checks", "Security checks", "Packages", "Packages", "Packages"]);
    expect(["deploy/updates.md", "deploy/synapse-rev", "docs/.github/x", "apps/package.json5", "README.md"].map(group)).toEqual([null, null, null, null, null]);
    // Only the notes right in deploy came out.
    expect(group("deploy/backup/README.md")).toBe("Packages");
  });
  it("reads GitHub's other patterns", () => {
    const owns = (pattern: string, path: string) => ownedBy(readCodeOwners(`${pattern} @ana`), path) !== null;
    expect([owns("*", "a/b.ts"), owns("*.js", "a/b.js"), owns("docs/*", "docs/a.md"), owns("docs/*", "docs/a/b.md"), owns("apps/", "x/apps/a"), owns("/apps/**/build.rs", "apps/build.rs"), owns("**/logs", "a/b/logs/x"), owns("/a/*.conf.json", "a/x.conf.json"), owns("/a/*.conf.json", "a/b/x.conf.json"), owns("!a", "a")]).toEqual([true, true, true, false, true, true, true, true, false, false]);
  });
});

const HEAD = "b".repeat(40);
const URL_1 = "https://github.com/ana/site/pull/1";
function setup({ files = [["src/a.ts"], ["deploy/Dockerfile"]] as string[][], reviews = [] as object[], rule = true, author = "ana-agents", runs = [{ status: "completed", conclusion: "success" }] as object[], owners = OWNERS as string | null, status = {} as Record<string, number> } = {}) {
  const asked: { path: string; method: string; body: unknown }[] = [];
  const fetchFn = (async (input: string, init: RequestInit) => {
    const path = input.replace("https://api.github.com/repos/ana/site", "");
    asked.push({ path, method: init.method ?? "GET", body: init.body });
    const answer = (key: string, json: unknown) => (status[key] ? new Response("{}", { status: status[key] }) : new Response(JSON.stringify(json)));
    if (path === "/pulls/1") return answer("pull", { number: 1, title: "Faster updates", html_url: URL_1, state: "open", merged_at: null, user: { login: author }, head: { sha: HEAD }, base: { ref: "main", sha: "a".repeat(40) }, changed_files: files.length });
    if (path.startsWith("/pulls/1/files")) return answer("files", files.map(([filename, previous_filename]) => ({ filename, previous_filename, additions: 2, deletions: 1 })));
    if (path.startsWith("/pulls/1/reviews")) return answer("reviews", reviews);
    if (path.startsWith("/rules")) return answer("rules", rule ? [{ type: "pull_request", parameters: { require_code_owner_review: true } }] : [{ type: "deletion" }]);
    if (path.includes("/check-runs")) return answer("runs", { total_count: runs.length, check_runs: runs });
    if (path.startsWith("/contents/.github/CODEOWNERS") && owners) return answer("owners", { encoding: "base64", content: Buffer.from(owners).toString("base64") });
    return new Response("{}", { status: 404 });
  }) as unknown as typeof fetch;
  const reviewsOf = createPullReviews({ token: async () => "secret", fetchFn });
  return { read: () => reviewsOf.read(URL_1), close: () => reviewsOf.close(URL_1), asked, reviewsOf };
}

describe("a pull request to approve", () => {
  it("puts what's protected under its heading, and counts the rest", async () => {
    expect(await setup().read()).toMatchObject({ number: 1, repo: "ana/site", state: "open", waits: true, own: false, changedSince: null, ordinary: 1, checks: { state: "passed", count: 1 }, protected: [{ group: "Packages", files: [{ path: "deploy/Dockerfile", additions: 2, deletions: 1 }] }] });
  });
  it("counts moving a file out of a protected place", async () => {
    expect((await setup({ files: [["docs/ci.yml", ".github/ci.yml"]] }).read())!.protected[0]!.group).toBe("Security checks");
  });
  it("waits for nobody when the repo has no such rule, or nothing protected changed", async () => {
    expect(await setup({ rule: false }).read()).toMatchObject({ waits: false, protected: [], ordinary: 2 });
    expect(await setup({ owners: null }).read()).toMatchObject({ waits: false, protected: [] });
    expect(await setup({ files: [["src/a.ts"]] }).read()).toMatchObject({ waits: false, ordinary: 1 });
  });
  it("stops waiting once an owner approved it as it is, and asks again when it changed", async () => {
    const review = (state: string, login: string, commit_id = HEAD) => ({ state, user: { login }, commit_id });
    expect(await setup({ reviews: [review("APPROVED", "Ana")] }).read()).toMatchObject({ waits: false, changedSince: null });
    expect(await setup({ reviews: [review("APPROVED", "ana-agents")] }).read()).toMatchObject({ waits: true });
    const old = "c".repeat(40);
    expect(await setup({ reviews: [review("DISMISSED", "ana", old)] }).read()).toMatchObject({ waits: true, changedSince: `${URL_1}/files/${old}..${HEAD}` });
  });
  it("knows a pull request its owner can't approve", async () => {
    expect(await setup({ author: "ana" }).read()).toMatchObject({ waits: true, own: true });
  });
  it("says nothing rather than guess when GitHub doesn't answer", async () => {
    for (const part of ["pull", "files", "reviews", "rules", "owners"]) expect(await setup({ status: { [part]: 502 } }).read()).toBeNull();
    expect(await setup().reviewsOf.read("https://github.com.evil.test/ana/site/pull/1")).toBeNull();
  });
  it("closes it", async () => {
    const { close, asked } = setup();
    expect(await close()).toBe(true);
    expect(asked).toEqual([{ path: "/pulls/1", method: "PATCH", body: '{"state":"closed"}' }]);
  });
});
