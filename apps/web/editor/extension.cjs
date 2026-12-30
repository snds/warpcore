/*
 * Warpcore inside VS Code, on a chat's own copy: the chat's changes in Source Control, and comments on its lines.
 * Everything it knows and does comes from the app's page around VS Code (src/code/code-link.tsx), through code.js. It
 * runs in VS Code's page and has no key to the app: it can ask for what's in `ask` below, and nothing else.
 */

/** Each file in a git diff: what happened to it, and its parts. */
function filesOf(diff) {
  const files = [];
  let file, hunk;
  for (const line of diff.split("\n")) {
    if (line.startsWith("diff --git ")) files.push((file = { path: "", was: "", state: "modified", hunks: [], whole: true })), (hunk = undefined);
    else if (!file) continue;
    else if (line.startsWith("@@ ")) {
      const at = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
      if (at) file.hunks.push((hunk = { start: Number(at[3]) - (at[4] === "0" ? 0 : 1), old: [], now: [], left: [Number(at[2] ?? 1), Number(at[4] ?? 1)] }));
    } else if (hunk && (hunk.left[0] > 0 || hunk.left[1] > 0)) {
      const text = line.slice(1);
      if (line[0] !== "+") hunk.old.push(text), hunk.left[0]--;
      if (line[0] !== "-") hunk.now.push(text), hunk.left[1]--;
    } else if (line.startsWith("\\") && hunk) hunk.open = true;
    else if (line.startsWith("new file")) file.state = "added";
    else if (line.startsWith("deleted file")) file.state = "deleted";
    else if (line.startsWith("rename from ")) (file.was = name(line.slice(12))), (file.state = "renamed");
    else if (line.startsWith("rename to ")) file.path = name(line.slice(10));
    else if (line.startsWith("--- ")) file.was = side(line.slice(4)) || file.was;
    else if (line.startsWith("+++ ")) file.path = side(line.slice(4)) || file.was;
    else if (line.startsWith("Binary files") || line.startsWith("GIT binary")) file.whole = false;
  }
  return files.filter((it) => it.path);
}
/** Git puts a name it finds unusual in quotes, with its bytes written out. */
function name(text) {
  if (!text.startsWith('"')) return text.replace(/\t$/, "");
  const bytes = [];
  const plain = { n: 10, t: 9, r: 13, '"': 34, "\\": 92, a: 7, b: 8, f: 12, v: 11 };
  for (const [it, octal, other] of text.slice(1, text.lastIndexOf('"')).matchAll(/\\([0-7]{3})|\\(.)|[^\\]+/gs))
    bytes.push(...(octal ? [Number.parseInt(octal, 8)] : other ? [plain[other]] : new TextEncoder().encode(it)));
  return new TextDecoder().decode(new Uint8Array(bytes));
}
const side = (text) => (text.startsWith("/dev/null") ? "" : name(text).slice(2));

/** A file as it was before its change. Null when the change and the file don't fit: one of them moved on since. */
function before(text, hunks) {
  const end = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text.split(end);
  for (const { start, old, now } of [...hunks].reverse()) {
    if (now.some((line, at) => lines[start + at]?.replace(/\r$/, "") !== line.replace(/\r$/, ""))) return null;
    lines.splice(start, now.length, ...old.map((line) => line.replace(/\r$/, "")));
  }
  return lines.join(end);
}

/** The line a comment is on now, from 0: its own number if it still reads the same, else the one line that does, else the number. */
function lineOf(lines, { line, code }) {
  if (lines[line - 1] === code) return line - 1;
  const same = code.trim() ? lines.flatMap((it, at) => (it === code ? [at] : [])) : [];
  return same.length === 1 ? same[0] : Math.min(line, Math.max(lines.length, 1)) - 1;
}

function activate(context) {
  const vscode = require("vscode");
  const root = vscode.workspace.workspaceFolders?.[0]?.uri;
  if (!root) return;
  const keep = (it) => (context.subscriptions.push(it), it);
  const channel = new BroadcastChannel(`warpcore:${root.path}`);
  keep({ dispose: () => channel.close() });
  const at = (path) => vscode.Uri.joinPath(root, path);
  const pathOf = (uri) => (uri.scheme === root.scheme && uri.path.startsWith(`${root.path}/`) ? uri.path.slice(root.path.length + 1) : null);
  const read = async (uri) => vscode.workspace.fs.readFile(uri).then((it) => new TextDecoder().decode(it), () => null);

  /** What the page last said. Null: this folder is the person's own, or no chat goes with it. */
  let chat = null;
  let files = new Map();
  let asks = 0;
  const waiting = new Map();
  /** Says whether the app did it. Never answered, it didn't. */
  const ask = (what) =>
    new Promise((done) => {
      const id = ++asks;
      const over = setTimeout(() => (waiting.delete(id), done(false)), 20_000);
      waiting.set(id, (ok) => (clearTimeout(over), waiting.delete(id), done(ok)));
      channel.postMessage({ to: "chat", id, ...what });
    });

  // Changes.
  const WAS = "warpcore-before";
  const was = new Map();
  const wasChanged = keep(new vscode.EventEmitter());
  const marksChanged = keep(new vscode.EventEmitter());
  const wasUri = (path) => vscode.Uri.from({ scheme: WAS, path: `/${path}` });
  keep(vscode.workspace.registerTextDocumentContentProvider(WAS, { onDidChange: wasChanged.event, provideTextDocumentContent: (uri) => was.get(uri.path.slice(1)) ?? "" }));
  /** Reads what a file was. With nothing of it in the changes, that's what it is. */
  const readBefore = async (path) => {
    const file = files.get(path);
    const now = file?.state === "deleted" ? "" : await read(at(path));
    const then = file?.state === "added" ? "" : now === null ? null : before(now, file?.hunks ?? []);
    if (then === null || was.get(path) === then) return;
    was.set(path, then);
    wasChanged.fire(wasUri(path));
  };
  const LOOK = { modified: ["M", "Changed", "gitDecoration.modifiedResourceForeground"], renamed: ["R", "Renamed", "gitDecoration.renamedResourceForeground"], added: ["A", "New", "gitDecoration.addedResourceForeground"], deleted: ["D", "Deleted", "gitDecoration.deletedResourceForeground"] };
  keep(
    vscode.window.registerFileDecorationProvider({
      onDidChangeFileDecorations: marksChanged.event,
      provideFileDecoration: (uri) => {
        const look = LOOK[files.get(pathOf(uri))?.state];
        return look && { badge: look[0], tooltip: look[1], color: new vscode.ThemeColor(look[2]), propagate: true };
      },
    }),
  );
  let source = null;
  const showChanges = async () => {
    if (!chat) return;
    if (!source) {
      source = keep(vscode.scm.createSourceControl("warpcore", "Warpcore", root));
      source.inputBox.visible = false;
      source.quickDiffProvider = {
        provideOriginalResource: async (uri) => {
          const path = pathOf(uri);
          if (path === null) return undefined;
          if (!was.has(path)) await readBefore(path);
          return was.has(path) ? wasUri(path) : undefined;
        },
      };
      source.changes = source.createResourceGroup("changes", "Changes");
    }
    const old = files;
    files = new Map(filesOf(chat.diff ?? "").map((it) => [it.path, it]));
    await Promise.all([...new Set([...files.keys(), ...was.keys()])].map(readBefore));
    source.changes.resourceStates = [...files.values()].map((it) => ({
      resourceUri: at(it.path),
      command: it.whole
        ? { title: "Open", command: "vscode.diff", arguments: [wasUri(it.path), it.state === "deleted" ? wasUri("") : at(it.path), it.path.split("/").at(-1)] }
        : { title: "Open", command: "vscode.open", arguments: [at(it.path)] },
      decorations: { strikeThrough: it.state === "deleted", tooltip: LOOK[it.state][1] },
    }));
    source.count = files.size;
    marksChanged.fire([...new Set([...old.keys(), ...files.keys()])].map(at));
  };
  keep(vscode.workspace.onDidSaveTextDocument((it) => chat && pathOf(it.uri) !== null && channel.postMessage({ to: "chat", did: "saved" })));

  // Comments.
  const controller = keep(vscode.comments.createCommentController("warpcore", "Warpcore"));
  controller.options = { prompt: "Comment", placeHolder: "Comment" };
  controller.commentingRangeProvider = { provideCommentingRanges: (doc) => (chat && pathOf(doc.uri) !== null ? [new vscode.Range(0, 0, Math.max(doc.lineCount - 1, 0), 0)] : []) };
  const threads = new Map();
  const { Preview } = vscode.CommentMode;
  // As plain text, so nobody's words turn into a picture, or a link that hides where it goes.
  const plain = (text) => new vscode.MarkdownString().appendText(text);
  const said = (it) => [
    { id: it.id, body: plain(it.body), mode: Preview, author: { name: "You" }, label: it.note ? "Note" : undefined, contextValue: it.note ? "note" : "sent", timestamp: new Date(it.at) },
    ...(it.working || it.answer ? [{ body: plain(it.working ? "Working on it" : it.answer), mode: Preview, author: { name: "Agent" }, contextValue: "answer" }] : []),
  ];
  const showComments = async () => {
    const lines = new Map();
    for (const it of chat?.comments ?? []) {
      const key = JSON.stringify([it.path, it.line, it.code]);
      lines.set(key, [...(lines.get(key) ?? []), it]);
    }
    for (const [key, thread] of threads) if (!lines.has(key)) thread.dispose(), threads.delete(key);
    for (const [key, list] of lines) {
      const text = await read(at(list[0].path));
      if (text === null) continue;
      const line = lineOf(text.split(/\r?\n/), list[0]);
      const range = new vscode.Range(line, 0, line, 0);
      let thread = threads.get(key);
      if (!thread) threads.set(key, (thread = controller.createCommentThread(at(list[0].path), range, []))), (thread.collapsibleState = vscode.CommentThreadCollapsibleState.Collapsed);
      if (thread.range?.start.line !== line) thread.range = range;
      thread.label = `Line ${line + 1}`;
      const next = JSON.stringify(list);
      if (thread.shown !== next) (thread.shown = next), (thread.comments = list.flatMap(said)), (thread.ids = list.map((it) => it.id));
    }
  };

  /** Keeps the box and its words until the app has them. */
  const add = async ({ thread, text }, send) => {
    const path = pathOf(thread.uri);
    const words = text.trim();
    if (!chat || path === null || !words || thread.sending) return;
    thread.sending = true;
    const line = thread.range?.start.line ?? 0;
    const doc = await vscode.workspace.openTextDocument(thread.uri);
    const ours = [...threads.values()].includes(thread);
    const before = thread.comments;
    thread.comments = [...before, { body: plain(words), mode: Preview, author: { name: "You" }, contextValue: "sent" }];
    const ok = await ask({ do: "add", path, line: line + 1, code: doc.lineAt(Math.min(line, doc.lineCount - 1)).text, body: words, send });
    thread.sending = false;
    if (!ok) {
      thread.comments = before;
      const again = await vscode.window.showErrorMessage("That comment wasn't saved.", "Try again");
      return again ? add({ thread, text }, send) : undefined;
    }
    thread.shown = undefined;
    // What the person started becomes the app's own, which comes back with the next word from it.
    if (!ours) thread.dispose();
    await showComments();
  };
  const on = (name, run) => keep(vscode.commands.registerCommand(`warpcore.comment.${name}`, run));
  on("send", (reply) => add(reply, true));
  on("note", (reply) => add(reply, false));
  on("resolve", (thread) => Promise.all((thread.ids ?? []).map((id) => ask({ do: "resolve", comment: id }))));
  on("delete", async (comment) => {
    if (await vscode.window.showWarningMessage("Delete this note?", { modal: true }, "Delete")) await ask({ do: "delete", comment: comment.id });
  });

  let work = Promise.resolve();
  channel.onmessage = ({ data }) => {
    if (data?.to !== "code") return;
    if (data.done) return void waiting.get(data.done)?.(data.ok === true);
    if (data.chat === undefined) return;
    chat = data.chat;
    void vscode.commands.executeCommand("setContext", "warpcore.canSend", chat?.canSend === true);
    // One at a time, so an older word never lands over a newer one.
    work = work.then(showChanges).then(showComments).catch((error) => console.error("Warpcore:", error));
  };
  channel.postMessage({ to: "chat", did: "started" });
}

module.exports = { activate, filesOf, before, lineOf };
