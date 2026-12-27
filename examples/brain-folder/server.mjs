#!/usr/bin/env node
// "Your own" brain, the example (Warpcore T2.5, D20): a folder of Markdown notes, such as an Obsidian vault,
// served as the small web service Warpcore's server calls. No dependencies: Node 22 or later.
//
//   BRAIN_DIR=/path/to/notes BRAIN_TOKEN=<32+ random characters> node server.mjs
//
// Optional: BRAIN_PORT (7600), BRAIN_HOST (0.0.0.0), BRAIN_READ_ONLY=1 (Warpcore never proposes a change),
// BRAIN_PER_PERSON=1 (one folder per person who signs in to Warpcore, instead of one shared set of notes).
//
// The wire shape is docs/brain/your-own.md (schemas: packages/contracts/src/brain-wire.ts). Copy this file and
// change the four storage helpers marked STORAGE to put another system behind the same calls.
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { dirname, join, relative, sep } from "node:path";

// Set by createBrainServer. The command at the bottom reads them from the environment.
let ROOT = "";
let TOKEN = "";
// Read-only: Warpcore reads and cites the notes, and never proposes a change.
let READ_ONLY = false;
// One folder per person under the notes folder. Otherwise everyone Warpcore asks for reads the same notes.
let PER_PERSON = false;
const MAX_BODY = 1024 * 1024;
const NOTE_MAX = 512 * 1024;

/** A refusal Warpcore understands: a 4xx with `{ error: { code } }`. */
class Refused extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

const sha = (text) => createHash("sha256").update(text).digest("hex");
// Ids look like Synapse's (`n-` and 8 letters), and come from where the note lives, so a note keeps its id.
const ALPHABET = "0123456789abcdefghjkmnpqrstvwxyz";
const idFor = (scopeDir, path) => {
  const bytes = createHash("sha256").update(`${scopeDir}\0${path}`).digest();
  let id = "n-";
  for (let i = 0; i < 8; i++) id += ALPHABET[bytes[i] % 32];
  return id;
};
const kindOf = (path) => (/(^|\/)memory\//.test(path) ? "memory" : /(^|\/)decisions?\//.test(path) ? "decision" : "note");

/** A note's name: ends in .md, plain folder names, nothing hidden, nothing above its folder. */
function checkPath(path) {
  const parts = typeof path === "string" ? path.split("/") : [];
  const plain = parts.length > 0 && parts.every((p) => /^[A-Za-z0-9][A-Za-z0-9 ._-]*$/.test(p) && p !== "." && p !== "..");
  if (!plain || !path.endsWith(".md")) throw new Refused(400, "bad_path");
  return path;
}

// Where a scope's notes are: `workspace/` for the person's own, and one folder per project (its folder name, or its id).
const personDir = (person) => (PER_PERSON ? join(ROOT, sha(person).slice(0, 32)) : ROOT);
const scopeName = (projectId, projectFolder) => {
  if (projectId === null) return "workspace";
  const name = projectFolder ?? projectId;
  if (!/^[A-Za-z0-9][A-Za-z0-9 ._-]*$/.test(name) || name === "workspace") throw new Refused(400, "bad_path");
  return name;
};

// The service's own bookkeeping, beside the notes: proposals, each note's version, and which folder is which project.
const statePath = (person) => join(personDir(person), ".warpcore-brain.json");
async function loadState(person) {
  const text = await readFile(statePath(person), "utf8").catch(() => null);
  return text ? JSON.parse(text) : { proposals: [], versions: {}, scopes: {} };
}
async function saveState(person, state) {
  const file = statePath(person);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(`${file}.tmp`, JSON.stringify(state));
  await rename(`${file}.tmp`, file);
}

// STORAGE: read one note, or null.
async function readNote(person, scope, path) {
  const text = await readFile(join(personDir(person), scope, path), "utf8").catch(() => null);
  return text;
}
// STORAGE: write one note, or delete it with null.
async function writeNote(person, scope, path, text) {
  const file = join(personDir(person), scope, path);
  if (text === null) return rm(file, { force: true });
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, text);
}
// STORAGE: every note path in a scope.
async function listPaths(person, scope) {
  const top = join(personDir(person), scope);
  const out = [];
  async function walk(dir) {
    for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
      if (entry.name.startsWith(".")) continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) await walk(full);
      else if (entry.isFile() && entry.name.endsWith(".md") && (await stat(full)).size <= NOTE_MAX) out.push(relative(top, full).split(sep).join("/"));
    }
  }
  await walk(top);
  return out.sort();
}
// STORAGE: every scope folder there is.
async function listScopes(person) {
  return (await readdir(personDir(person), { withFileTypes: true }).catch(() => []))
    .filter((e) => e.isDirectory() && !e.name.startsWith("."))
    .map((e) => e.name);
}

// STORAGE: when a note last changed. Leave `changedAt` out if your system doesn't know.
async function noteFrom(state, person, scope, projectId, path, text) {
  const itemId = idFor(scope, path);
  const changedAt = await stat(join(personDir(person), scope, path)).then((s) => s.mtime.toISOString(), () => undefined);
  return { itemId, projectId, kind: kindOf(path), path, text, version: state.versions[itemId] ?? 1, hash: sha(text), changedAt };
}

async function notesIn(person, state, scope, projectId) {
  const notes = [];
  for (const path of await listPaths(person, scope)) {
    const text = await readNote(person, scope, path);
    if (text !== null) notes.push(await noteFrom(state, person, scope, projectId, path, text));
  }
  return notes;
}

/** Unchanged lines at the start and the end, the rest removed and added: enough for See diff. */
function lineDiff(before, after) {
  const a = before === null ? [] : before.split("\n");
  const b = after.split("\n");
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  return [
    ...a.slice(0, start).map((l) => ` ${l}`),
    ...a.slice(start, a.length - end).map((l) => `-${l}`),
    ...b.slice(start, b.length - end).map((l) => `+${l}`),
    ...a.slice(a.length - end).map((l) => ` ${l}`),
  ].join("\n");
}

/** Remembers which folder holds which project, so a note found later by its id knows its project. */
function scopeOf(state, projectId, projectFolder) {
  const scope = scopeName(projectId, projectFolder);
  state.scopes[scope] = projectId;
  return scope;
}

const CALLS = {
  async context({ person, projectId, projectFolder, question, limit }) {
    const state = await loadState(person);
    const scope = scopeOf(state, projectId, projectFolder ?? null);
    // A plain word match, line by line. Swap in your own search: only the answer's shape matters to Warpcore.
    const words = String(question).toLowerCase().match(/[a-z0-9$]{3,}/g) ?? [];
    const hits = [];
    for (const note of await notesIn(person, state, scope, projectId)) {
      note.text.split("\n").forEach((line, i) => {
        const lower = line.toLowerCase();
        const score = words.filter((w) => lower.includes(w)).length;
        if (score > 0) hits.push({ score, citation: { itemId: note.itemId, projectId, path: note.path, lines: { from: i + 1, to: i + 1 }, text: line, hash: note.hash } });
      });
    }
    hits.sort((x, y) => y.score - x.score);
    return { sources: hits.slice(0, limit ?? 5).map((h) => h.citation), asOf: new Date().toISOString() };
  },
  async notes({ person, projectId, projectFolder }) {
    const state = await loadState(person);
    return { notes: await notesIn(person, state, scopeOf(state, projectId, projectFolder ?? null), projectId) };
  },
  async nameItem({ person, projectId, projectFolder, path }) {
    return { itemId: idFor(scopeName(projectId, projectFolder ?? null), checkPath(path)) };
  },
  async resolve({ person, itemId }) {
    const state = await loadState(person);
    for (const scope of await listScopes(person)) {
      const projectId = scope === "workspace" ? null : (state.scopes[scope] ?? scope);
      for (const path of await listPaths(person, scope)) {
        if (idFor(scope, path) !== itemId) continue;
        const text = await readNote(person, scope, path);
        if (text !== null) return { note: await noteFrom(state, person, scope, projectId, path, text) };
      }
    }
    return { note: null };
  },
  async propose({ person, projectId, projectFolder, path, after }) {
    if (typeof after !== "string" || Buffer.byteLength(after) > NOTE_MAX) throw new Refused(400, "bad_path");
    const state = await loadState(person);
    const scope = scopeOf(state, projectId, projectFolder ?? null);
    const before = await readNote(person, scope, checkPath(path));
    const proposal = {
      id: randomUUID(),
      itemId: before === null ? null : idFor(scope, path),
      projectId,
      path,
      before,
      after,
      diff: lineDiff(before, after),
      state: "waiting",
      createdAt: new Date().toISOString(),
    };
    state.proposals.push({ ...proposal, scope, seq: state.proposals.length });
    await saveState(person, state);
    return { proposal };
  },
  async proposals({ person, projectId, projectFolder }) {
    const state = await loadState(person);
    const scope = scopeName(projectId, projectFolder ?? null);
    const mine = state.proposals.filter((p) => p.scope === scope).sort((a, b) => b.seq - a.seq);
    return { proposals: mine.map(({ scope: _s, seq: _q, ...p }) => p) };
  },
  async apply({ person, proposalId }) {
    const state = await loadState(person);
    const p = state.proposals.find((x) => x.id === proposalId);
    if (!p) throw new Refused(404, "not_found");
    if (p.state !== "waiting") throw new Refused(409, "not_waiting");
    // Applying over an edit made since the proposal would lose that edit.
    if ((await readNote(person, p.scope, p.path)) !== p.before) throw new Refused(409, "changed");
    await writeNote(person, p.scope, p.path, p.after);
    const itemId = idFor(p.scope, p.path);
    state.versions[itemId] = p.before === null && state.versions[itemId] === undefined ? 1 : (state.versions[itemId] ?? 1) + 1;
    p.state = "applied";
    p.itemId = itemId;
    await saveState(person, state);
    return { note: await noteFrom(state, person, p.scope, p.projectId, p.path, p.after) };
  },
  async undo({ person, proposalId }) {
    const state = await loadState(person);
    const p = state.proposals.find((x) => x.id === proposalId);
    if (!p) throw new Refused(404, "not_found");
    if (p.state !== "applied") throw new Refused(409, "not_waiting");
    await writeNote(person, p.scope, p.path, p.before);
    const itemId = idFor(p.scope, p.path);
    state.versions[itemId] = (state.versions[itemId] ?? 1) + 1;
    p.state = "undone";
    await saveState(person, state);
    return { note: p.before === null ? null : await noteFrom(state, person, p.scope, p.projectId, p.path, p.before) };
  },
};
const WRITES = new Set(["propose", "proposals", "apply", "undo"]);

function authorized(header) {
  const given = Buffer.from(String(header ?? "").replace(/^Bearer /, ""));
  const want = Buffer.from(TOKEN);
  return given.length === want.length && timingSafeEqual(given, want);
}

function reply(res, status, body) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

/** One service at a time per process: the options are module-wide, which keeps the example short. */
export function createBrainServer({ dir, token, readOnly = false, perPerson = false }) {
  ROOT = dir;
  TOKEN = token;
  READ_ONLY = readOnly;
  PER_PERSON = perPerson;
  return createServer(async (req, res) => {
    try {
      if (!authorized(req.headers.authorization)) return reply(res, 401, { error: { code: "unauthenticated" } });
      if (req.method === "GET" && req.url === "/v1/about") return reply(res, 200, { name: "Markdown folder", version: 1, writes: !READ_ONLY });
      const name = req.method === "POST" && req.url?.startsWith("/v1/") ? req.url.slice(4) : "";
      if (!Object.hasOwn(CALLS, name)) return reply(res, 404, { error: { code: "not_found" } });
      if (READ_ONLY && WRITES.has(name)) return reply(res, 409, { error: { code: "read_only" } });
      let size = 0;
      const chunks = [];
      for await (const chunk of req) {
        size += chunk.length;
        if (size > MAX_BODY) return reply(res, 413, { error: { code: "bad_path" } });
        chunks.push(chunk);
      }
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
      if (typeof body.person !== "string" || !body.person) return reply(res, 400, { error: { code: "bad_path" } });
      if ("projectId" in body && body.projectId !== null && typeof body.projectId !== "string") return reply(res, 400, { error: { code: "bad_path" } });
      return reply(res, 200, await CALLS[name](body));
    } catch (err) {
      if (err instanceof Refused) return reply(res, err.status, { error: { code: err.code } });
      if (err instanceof SyntaxError) return reply(res, 400, { error: { code: "bad_path" } });
      console.error("brain-folder:", err);
      return reply(res, 500, { error: { code: "internal" } });
    }
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const dir = process.env.BRAIN_DIR;
  const token = process.env.BRAIN_TOKEN ?? "";
  const port = Number(process.env.BRAIN_PORT ?? 7600);
  const host = process.env.BRAIN_HOST ?? "0.0.0.0";
  const readOnly = process.env.BRAIN_READ_ONLY === "1";
  if (!dir || token.length < 32) {
    console.error("Set BRAIN_DIR to the notes folder and BRAIN_TOKEN to 32 or more random characters.");
    process.exit(1);
  }
  createBrainServer({ dir, token, readOnly, perPerson: process.env.BRAIN_PER_PERSON === "1" }).listen(port, host, () =>
    console.log(`brain-folder: ${dir} on ${host}:${port}${readOnly ? ", read-only" : ""}`),
  );
}
