import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { editLine, MOVED_ON, NOTHING_LEFT } from "./edit-line";

const lines = (n: number, change: Record<number, string> = {}) => Array.from({ length: n }, (_, i) => change[i + 1] ?? `line ${i + 1}`).join("\n") + "\n";

/** A real repo: its diff, and what a diff makes of the files as they were, as git puts it on. */
function repo(before: Record<string, string>, after: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), "edit-line-"));
  const git = (args: string[], input?: string) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "core.autocrlf=false", ...args], { cwd: dir, encoding: "utf8", input });
  const write = (files: Record<string, string>) => {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), text);
    }
  };
  git(["init", "-q"]);
  write(before);
  git(["add", "-A"]);
  git(["commit", "-qm", "x", "--allow-empty"]);
  write(after);
  git(["add", "-A"]);
  const diff = git(["diff", "--cached", "--binary"]);
  return {
    diff,
    read: async (path: string) => before[path] ?? null,
    on(next: string, path: string) {
      git(["reset", "-q", "--hard"]);
      git(["apply", "--index", "--whitespace=nowarn"], next);
      return readFileSync(join(dir, path), "utf8");
    },
    done: () => rmSync(dir, { recursive: true, force: true }),
  };
}

const edited = async (before: Record<string, string>, after: Record<string, string>, change: { path: string; line: number; code: string; text: string }) => {
  const r = repo(before, after);
  try {
    const it = await editLine(r.diff, change, r.read);
    return { ...it, text: r.on(it.diff, change.path) };
  } finally {
    r.done();
  }
};

describe("changing a line by hand", () => {
  it("changes a line the agent wrote, and git still takes the whole diff", async () => {
    const it = await edited({ "a.txt": lines(40), "b.txt": "b\n" }, { "a.txt": lines(40, { 5: "five", 30: "thirty" }), "b.txt": "bee\n" }, { path: "a.txt", line: 30, code: "thirty", text: "30" });
    expect(it.text).toBe(lines(40, { 5: "five", 30: "30" }));
    expect(it.diff).toContain("+bee");
    expect(it.gone).toBe(false);
  });

  it("changes a line the agent didn't touch, or makes it several", async () => {
    const it = await edited({ "a.txt": lines(40) }, { "a.txt": lines(40, { 5: "five" }) }, { path: "a.txt", line: 20, code: "line 20", text: "one\ntwo" });
    expect(it.text).toBe(lines(40, { 5: "five", 20: "one\ntwo" }));
  });

  it("changes a new file's line", async () => {
    expect((await edited({}, { "new.txt": "a\nb\n" }, { path: "new.txt", line: 2, code: "b", text: "c" })).text).toBe("a\nc\n");
  });

  it("keeps a last line with no line break, and Windows line ends, as they are", async () => {
    expect((await edited({ "a.txt": "a\nb" }, { "a.txt": "a\nB" }, { path: "a.txt", line: 2, code: "B", text: "bb" })).text).toBe("a\nbb");
    expect((await edited({ "a.txt": "a\nb" }, { "a.txt": "A\nb" }, { path: "a.txt", line: 1, code: "A", text: "aa" })).text).toBe("aa\nb");
    expect((await edited({ "a.txt": "a\r\nb\r\n" }, { "a.txt": "a\r\nB\r\n" }, { path: "a.txt", line: 2, code: "B", text: "x\ny" })).text).toBe("a\r\nx\r\ny\r\n");
  });

  it("lets a file go once it's as it was, and says so when that was the only change", async () => {
    const change = { path: "a.txt", line: 1, code: "A", text: "a" };
    const it = await edited({ "a.txt": "a\n", "b.txt": "b\n" }, { "a.txt": "A\n", "b.txt": "B\n" }, change);
    expect(it).toMatchObject({ gone: true, text: "a\n" });
    expect(it.diff).not.toContain("a.txt");
    await expect(edited({ "a.txt": "a\n" }, { "a.txt": "A\n" }, change)).rejects.toThrow(NOTHING_LEFT);
  });

  it("refuses a line that isn't what the person saw", async () => {
    for (const change of [{ path: "a.txt", line: 1, code: "other", text: "x" }, { path: "a.txt", line: 9, code: "", text: "x" }, { path: "b.txt", line: 1, code: "A", text: "x" }]) await expect(edited({ "a.txt": "a\n" }, { "a.txt": "A\n" }, change)).rejects.toThrow(MOVED_ON);
  });
});
