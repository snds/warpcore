import { type WorkspaceSource, WorkspaceLocked } from "./context";

/** A skill as the fake router knows it: the words that trigger it, and the files it loads. */
export type FakeSkill = { name: string; triggers: string[]; paths: string[] };

/**
 * A stand-in for Synapse's router and files, for tests and for a server with no Synapse yet. It matches
 * the way sy-route does at its simplest: a trigger anywhere in the request, ignoring case.
 */
export function fakeWorkspace(skills: FakeSkill[], files: Record<string, string>, state: { locked?: boolean; down?: boolean } = {}): WorkspaceSource {
  const check = () => {
    if (state.down) throw new Error("connect ENOENT");
    if (state.locked) throw new WorkspaceLocked("locked: unlock to see or change the workspace");
  };
  return {
    async route(request) {
      check();
      const asked = request.toLowerCase();
      const matched = skills.filter((skill) => skill.triggers.some((t) => asked.includes(t.toLowerCase())));
      const paths = [...new Set(matched.flatMap((skill) => skill.paths))];
      return { skills: matched.map((skill) => skill.name), paths };
    },
    async read(path) {
      check();
      const text = files[path];
      if (text === undefined) throw new Error("no such file");
      return text;
    },
  };
}
