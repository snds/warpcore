import { createHash } from "node:crypto";

/**
 * GitHub's REST API for the few calls Accept makes, in memory, for tests. It keeps refs, commits, trees
 * and blobs as GitHub's Git Data API does, and refuses a fast-forward that isn't one, as GitHub does.
 */
export function fakeGitHub(options: { token: string; owner: string; repo: string; files: Record<string, string>; branch?: string }) {
  const sha = (text: string) => createHash("sha1").update(text).digest("hex");
  const blobs = new Map<string, string>();
  const trees = new Map<string, Map<string, { mode: string; blob: string }>>();
  const commits = new Map<string, { tree: string; parents: string[]; message: string }>();
  const refs = new Map<string, string>();
  const pulls: { title: string; head: string; base: string; body: string; url: string }[] = [];
  const seen: { method: string; url: string; body: string; authorization: string | null }[] = [];

  const putTree = (entries: Map<string, { mode: string; blob: string }>) => {
    const id = sha(JSON.stringify([...entries].sort()) + Math.random());
    trees.set(id, entries);
    return id;
  };
  const putBlob = (text: string) => {
    const id = sha(`blob ${text}`);
    blobs.set(id, text);
    return id;
  };
  const putCommit = (tree: string, parents: string[], message: string) => {
    const id = sha(`${tree} ${parents.join(",")} ${message} ${Math.random()}`);
    commits.set(id, { tree, parents, message });
    return id;
  };

  const first = new Map(Object.entries(options.files).map(([path, text]) => [path, { mode: "100644", blob: putBlob(text) }]));
  refs.set(options.branch ?? "main", putCommit(putTree(first), [], "first"));

  const prefix = `/repos/${options.owner}/${options.repo}`;
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

  const fetchFn = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? init.body : "";
    const headers = new Headers(init?.headers);
    seen.push({ method, url: url.toString(), body, authorization: headers.get("authorization") });
    if (headers.get("authorization") !== `Bearer ${options.token}`) return json(401, { message: "Bad credentials" });
    if (!url.pathname.startsWith(prefix)) return json(404, { message: "Not Found" });
    const path = url.pathname.slice(prefix.length);
    const data = body ? (JSON.parse(body) as Record<string, unknown>) : {};
    let m: RegExpExecArray | null;

    if (method === "GET" && (m = /^\/git\/ref\/heads\/(.+)$/.exec(path))) {
      const head = refs.get(decodeURIComponent(m[1]!));
      return head ? json(200, { object: { sha: head } }) : json(404, { message: "Not Found" });
    }
    // How far `head` has gone past `from`, by first parents, as GitHub's compare says it.
    if (method === "GET" && (m = /^\/compare\/([0-9a-f]{40})\.\.\.(.+)$/.exec(path))) {
      let at = refs.get(decodeURIComponent(m[2]!));
      let ahead = 0;
      while (at && at !== m[1]) {
        ahead += 1;
        at = commits.get(at)?.parents[0];
      }
      return at ? json(200, { ahead_by: ahead }) : json(404, { message: "Not Found" });
    }
    if (method === "GET" && (m = /^\/git\/commits\/([0-9a-f]{40})$/.exec(path))) {
      const commit = commits.get(m[1]!);
      return commit ? json(200, { sha: m[1], tree: { sha: commit.tree } }) : json(404, {});
    }
    if (method === "GET" && (m = /^\/contents\/(.+)$/.exec(path))) {
      const commit = commits.get(url.searchParams.get("ref") ?? "");
      const file = commit && trees.get(commit.tree)?.get(m[1]!.split("/").map(decodeURIComponent).join("/"));
      if (!file) return json(404, { message: "Not Found" });
      const text = blobs.get(file.blob)!;
      return json(200, { type: "file", encoding: "base64", content: Buffer.from(text, "utf8").toString("base64"), size: Buffer.byteLength(text) });
    }
    if (method === "POST" && path === "/git/blobs") {
      return json(201, { sha: putBlob(Buffer.from(String(data.content), "base64").toString("utf8")) });
    }
    if (method === "POST" && path === "/git/trees") {
      const base = trees.get(String(data.base_tree));
      if (!base) return json(422, {});
      const next = new Map(base);
      for (const entry of data.tree as { path: string; mode: string; sha: string | null }[]) {
        if (entry.sha === null) next.delete(entry.path);
        else next.set(entry.path, { mode: entry.mode, blob: entry.sha });
      }
      return json(201, { sha: putTree(next) });
    }
    if (method === "POST" && path === "/git/commits") {
      return json(201, { sha: putCommit(String(data.tree), data.parents as string[], String(data.message)) });
    }
    if (method === "POST" && path === "/git/refs") {
      const ref = String(data.ref).replace(/^refs\/heads\//, "");
      if (refs.has(ref)) return json(422, { message: "Reference already exists" });
      refs.set(ref, String(data.sha));
      return json(201, {});
    }
    if (method === "PATCH" && (m = /^\/git\/refs\/heads\/(.+)$/.exec(path))) {
      const ref = decodeURIComponent(m[1]!);
      const current = refs.get(ref);
      const next = String(data.sha);
      if (!current) return json(422, {});
      // A fast-forward: the new commit has the current one as its parent.
      if (!data.force && !commits.get(next)?.parents.includes(current)) return json(422, { message: "Update is not a fast forward" });
      refs.set(ref, next);
      return json(200, {});
    }
    if (method === "POST" && path === "/pulls") {
      const pull = { title: String(data.title), head: String(data.head), base: String(data.base), body: String(data.body), url: `https://github.com/${options.owner}/${options.repo}/pull/${pulls.length + 1}` };
      pulls.push(pull);
      return json(201, { html_url: pull.url, number: pulls.length });
    }
    return json(404, { message: "Not Found" });
  }) as typeof fetch;

  /** The files on a branch, as text. */
  const filesOn = (branch: string) => {
    const head = refs.get(branch);
    if (!head) return null;
    const tree = trees.get(commits.get(head)!.tree)!;
    return Object.fromEntries([...tree].map(([path, entry]) => [path, blobs.get(entry.blob)!]));
  };

  /** Someone else's commit on a branch, so it has moved on. */
  const commitElsewhere = (branch: string, path: string, text: string) => {
    const head = refs.get(branch)!;
    const tree = new Map(trees.get(commits.get(head)!.tree)!);
    tree.set(path, { mode: "100644", blob: putBlob(text) });
    refs.set(branch, putCommit(putTree(tree), [head], "elsewhere"));
  };

  return { fetchFn, refs, pulls, seen, filesOn, commitElsewhere };
}
