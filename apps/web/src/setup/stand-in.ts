import type { LogPart, ServerCheck, SetupHost, SetupStatus } from "./host";

/** A computer that answers from memory: for the tests, and for looking at setup in a browser (`pnpm dev:setup`). */
export function standInHost(over: Partial<SetupStatus> = {}, answers: { server?: ServerCheck; log?: LogPart[] } = {}): SetupHost {
  const status: SetupStatus = { platform: "mac", versions: "Warpcore 0.0.0 · macOS 26.2", canRunHere: false, home: null, serverUrl: null, ...over };
  return {
    status: async () => ({ ...status }),
    checkServer: async (address) => answers.server ?? { ok: true, url: `https://${address.replace(/^https?:\/\//, "")}` },
    save: async (choice) => void Object.assign(status, choice),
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
