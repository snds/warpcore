import type { CreatedWorkspace, FoundWorkspace, LogPart, ServerCheck, SetupHost, SetupStatus } from "./host";

export const FOUND: FoundWorkspace[] = [
  { path: "/Users/ana/Documents/workspace", label: ["Documents", "workspace"], projects: 14, skills: 9, changed: 1_790_000_000, synapse: true },
  { path: "/Users/ana/Library/Mobile Documents/com~apple~CloudDocs/workspace-old", label: ["iCloud Drive", "workspace-old"], projects: 3, skills: 0, changed: 1_790_900_000, synapse: false },
];

/** A computer that answers from memory: for the tests, and for looking at setup in a browser (`pnpm dev:setup`). */
export function standInHost(over: Partial<SetupStatus> = {}, answers: { server?: ServerCheck; log?: LogPart[]; found?: FoundWorkspace[]; created?: CreatedWorkspace } = {}): SetupHost {
  const status: SetupStatus = { platform: "mac", versions: "Warpcore 0.0.0 · macOS 26.2", canRunHere: false, home: null, serverUrl: null, workspace: null, ...over };
  return {
    status: async () => ({ ...status }),
    checkServer: async (address) => answers.server ?? { ok: true, url: `https://${address.replace(/^https?:\/\//, "")}` },
    save: async (choice) => void Object.assign(status, choice),
    allowFolders: async () => true,
    findWorkspaces: async () => answers.found ?? FOUND,
    suggestWorkspace: async () => ({ parent: "/Users/ana/Documents", name: "workspace" }),
    chooseFolder: async () => null,
    createWorkspace: async ({ parent, name }) =>
      answers.created ?? { ok: true, found: { path: `${parent}/${name}`, label: ["Documents", name], projects: 0, skills: 6, changed: null, synapse: false } },
    saveWorkspace: async (path) => void Object.assign(status, { workspace: path }),
    finish: async () => {},
    log: async () =>
      answers.log ?? [
        { text: "12:04:11 opening ", removed: false },
        { text: "~", removed: true },
        { text: "/Library/Warpcore\n12:04:12 key ", removed: false },
        { text: "[key removed]", removed: true },
      ],
    report: async () => {},
  };
}
