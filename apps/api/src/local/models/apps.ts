import { access } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { ThisComputer } from "@warpcore/contracts/this-computer";
import { z } from "zod";
import { findProgram } from "./programs";

type AppState = ThisComputer["apps"][number]["state"];
export type ModelApp = { id: "ollama" | "lmstudio"; label: string; baseUrl: string; state: AppState; models: string[] };

const Ollama = z.object({ models: z.array(z.object({ name: z.string(), size: z.number().optional() })) });
const LmStudio = z.object({ data: z.array(z.object({ id: z.string() })) });

/** Models that turn text into numbers. They can't chat. */
const NOT_CHAT = /embed|bge-|minilm|rerank/i;

const home = homedir();
const APPS = [
  {
    id: "ollama" as const,
    label: "Ollama",
    at: "http://127.0.0.1:11434",
    list: "/api/tags",
    // Largest first: of what someone chose to download, the biggest usually answers best.
    names: (body: unknown) => (Ollama.safeParse(body).data?.models ?? []).sort((a, b) => (b.size ?? 0) - (a.size ?? 0)).map((it) => it.name),
    program: "ollama",
    files: ["/Applications/Ollama.app", join(home, "Applications/Ollama.app"), join(home, "AppData/Local/Programs/Ollama/ollama app.exe")],
  },
  {
    id: "lmstudio" as const,
    label: "LM Studio",
    at: "http://127.0.0.1:1234",
    list: "/v1/models",
    names: (body: unknown) => (LmStudio.safeParse(body).data?.data ?? []).map((it) => it.id),
    program: "lms",
    files: ["/Applications/LM Studio.app", join(home, "Applications/LM Studio.app"), join(home, "AppData/Local/Programs/LM Studio/LM Studio.exe")],
  },
];

const LOOK_MS = 1_500;

/** Ollama and LM Studio on this computer, and only this one: each at its own fixed address. */
export async function lookForApps(fetchFn: typeof fetch = fetch, installed = isInstalled): Promise<ModelApp[]> {
  return Promise.all(
    APPS.map(async ({ id, label, at, list, names, program, files }) => {
      const app = { id, label, baseUrl: `${at}/v1` };
      try {
        const response = await fetchFn(`${at}${list}`, { signal: AbortSignal.timeout(LOOK_MS), redirect: "error" });
        if (response.ok) return { ...app, state: "ready" as const, models: names(await response.json()).filter((it) => !NOT_CHAT.test(it)) };
      } catch {
        // Not running, or something else has its port.
      }
      return { ...app, state: (await installed(files, program)) ? ("off" as const) : ("missing" as const), models: [] };
    }),
  );
}

async function isInstalled(files: string[], program: string): Promise<boolean> {
  for (const file of files) {
    if (
      await access(file).then(
        () => true,
        () => false,
      )
    )
      return true;
  }
  return (await findProgram(program)) !== null;
}

/** Which of its models takes which job: one made for code writes the code, if there is one. */
export function jobsFor(app: ModelApp): { alias: string; model: string }[] {
  const code = (name: string) => /cod(e|er|ing|estral)/i.test(name);
  const general = app.models.find((it) => !code(it)) ?? app.models[0];
  if (!general) return [];
  return [
    { alias: "general", model: `${app.id}/${general}` },
    { alias: "coding", model: `${app.id}/${app.models.find(code) ?? general}` },
  ];
}
