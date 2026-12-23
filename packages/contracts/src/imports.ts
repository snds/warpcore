import { z } from "zod";

/**
 * Importing work from other apps (import canvas, decisions 1-21): one importer, a small adapter per source.
 * A one-way, re-runnable snapshot. Claude comes first, from its export.
 */
/** As `Partition` in index.ts, kept here so this file needs nothing from it. */
const Partition = z.enum(["personal", "work"]);

/** Where an import comes from: a claude.ai export, or an agent app on the person's own computer. */
export const ImportSource = z.enum(["claude", "claude-code", "codex"]);
export const AgentApp = z.enum(["claude-code", "codex"]);
export type AgentApp = z.infer<typeof AgentApp>;
export type ImportSource = z.infer<typeof ImportSource>;

/** The work check (decision 3): a work project never joins personal ones. `unclear` asks once, with Skip first. */
export const WorkGuess = z.object({ guess: z.enum(["personal", "work", "unclear"]), why: z.string() });
export type WorkGuess = z.infer<typeof WorkGuess>;

/** One source project as the preview shows it. */
export const ImportPreviewProject = z.object({
  sourceId: z.string(),
  name: z.string(),
  description: z.string(),
  /** What it was in the source: a project of its own, or the repo or folder an agent app worked in. */
  kind: z.enum(["project", "repo", "folder"]).default("project"),
  /** The person left it out last time. */
  skipped: z.boolean().default(false),
  chats: z.number().int(),
  /** Chats not imported before: everything on a first import, what's new on a later one. */
  newChats: z.number().int(),
  artifacts: z.number().int(),
  files: z.number().int(),
  hasInstructions: z.boolean(),
  updatedAt: z.string().nullable(),
  work: WorkGuess,
  /** The Warpcore project it goes into by default: the one it went into before, or one with its name. */
  match: z.object({ projectId: z.string().uuid(), name: z.string(), partition: Partition, imported: z.boolean() }).nullable(),
});
export type ImportPreviewProject = z.infer<typeof ImportPreviewProject>;

/** POST /api/imports/claude (the export's bytes): what would come in. */
export const ImportPreview = z.object({
  id: z.string().uuid(),
  source: ImportSource,
  projects: z.array(ImportPreviewProject),
  /** Chats in no project: they land in the regular Chats list (decision 21). */
  loose: z.object({ chats: z.number().int(), newChats: z.number().int(), artifacts: z.number().int() }),
  /** What couldn't be read. */
  skipped: z.array(z.string()),
});
export type ImportPreview = z.infer<typeof ImportPreview>;

/** Where one source project goes: a new project (personal, or in the Work space), one already here, or nowhere. */
export const ImportPick = z
  .object({
    sourceId: z.string().min(1).max(200),
    to: z.union([z.literal("new"), z.literal("skip"), z.object({ projectId: z.string().uuid() }).strict()]),
    partition: Partition.default("personal"),
  })
  .strict();
export type ImportPick = z.infer<typeof ImportPick>;

/** POST /api/imports/:id/run */
export const ImportPlan = z
  .object({
    projects: z.array(ImportPick).max(500),
    /** Chats in no project: into the Chats list, or left out. */
    loose: z.enum(["chats", "skip"]).default("chats"),
    /** Chats of a skipped project: left out (the default), or into the Chats list too. */
    skippedChats: z.enum(["chats", "skip"]).default("skip"),
    /** Suggested projects the person approved: loose chats grouped into a new project, or added to one here. */
    groups: z
      .array(
        z
          .object({
            name: z.string().trim().min(1).max(120),
            chats: z.array(z.string().min(1).max(200)).min(1).max(1000),
            to: z.union([z.literal("new"), z.literal("skip"), z.object({ projectId: z.string().uuid() }).strict()]),
            partition: z.enum(["personal", "work"]).default("personal"),
          })
          .strict(),
      )
      .max(200)
      .default([]),
    /** Who writes each chat's resume brief (decision 20): the local model, or nobody (its last words instead). */
    briefs: z.enum(["local", "off"]).default("local"),
  })
  .strict();
export type ImportPlan = z.input<typeof ImportPlan>;

export const ImportState = z.enum(["preview", "running", "done", "failed", "removed"]);
export type ImportState = z.infer<typeof ImportState>;

/** An import as Warpcore keeps it. */
export const ImportView = z.object({
  id: z.string().uuid(),
  source: ImportSource,
  state: ImportState,
  counts: z.object({ projects: z.number().int(), chats: z.number().int(), artifacts: z.number().int(), files: z.number().int(), failed: z.number().int() }),
  error: z.string().nullable(),
  createdAt: z.string().datetime(),
  finishedAt: z.string().datetime().nullable(),
  /** What didn't come in, each with why. The rest did (decision 12). */
  failures: z.array(z.object({ kind: z.enum(["project", "chat", "artifact", "file"]), sourceId: z.string(), title: z.string(), error: z.string() })),
  /** The projects its chats went into, by name. */
  into: z.array(z.string()),
  /** How far a running one is, in chats. */
  progress: z.object({ done: z.number().int(), total: z.number().int() }).nullable(),
});
export type ImportView = z.infer<typeof ImportView>;

export const ImportResponse = z.object({ import: ImportView });
export type ImportResponse = z.infer<typeof ImportResponse>;
/** Everything one source has brought in so far, over all its imports. */
export const ImportSourceTotals = z.object({
  source: ImportSource,
  chats: z.number().int(),
  projects: z.number().int(),
  /** What didn't come in and still hasn't. */
  failed: z.number().int(),
  lastAt: z.string().datetime(),
});
export type ImportSourceTotals = z.infer<typeof ImportSourceTotals>;
export const ImportsResponse = z.object({
  imports: z.array(ImportView),
  sources: z.array(ImportSourceTotals),
  /** Claude Code and Codex can be read on the person's Mac, through Synapse. */
  synapse: z.boolean(),
});
export type ImportsResponse = z.infer<typeof ImportsResponse>;

/** POST /api/imports/:id/suggest: groups of loose chats, each a new project or one already here (`into`). */
export const ImportSuggestion = z.object({ name: z.string(), chats: z.array(z.string()), into: z.string().nullable() });
export type ImportSuggestion = z.infer<typeof ImportSuggestion>;
export const ImportSuggestionsResponse = z.object({ suggestions: z.array(ImportSuggestion) });
export type ImportSuggestionsResponse = z.infer<typeof ImportSuggestionsResponse>;

/** GET /api/imports/:id/chats: the chats it brought in or added to. */
export const ImportChatsResponse = z.object({ chats: z.array(z.object({ id: z.string().uuid(), title: z.string() })) });
export type ImportChatsResponse = z.infer<typeof ImportChatsResponse>;

/** GET /api/this-computer/past-work: what other apps left on this computer. Desktop app only. */
export const PastWork = z.object({
  apps: z.array(
    z.object({
      app: AgentApp,
      chats: z.number().int(),
      projects: z.number().int(),
      /** Chats that aren't in Warpcore yet, or went on since. Projects the person left out don't count. */
      fresh: z.number().int(),
    }),
  ),
  /** The newest Claude export in Downloads. */
  export: z.object({ savedAt: z.string().datetime(), chats: z.number().int(), projects: z.number().int(), fresh: z.number().int() }).nullable(),
  /** New chats come in on their own. */
  auto: z.boolean(),
});
export type PastWork = z.infer<typeof PastWork>;
/** PUT /api/this-computer/past-work */
export const PastWorkSettings = z.object({ auto: z.boolean() }).strict();
/** POST /api/this-computer/past-work/preview: reads one source, and says what would come in. */
export const PastWorkSource = z.object({ source: ImportSource }).strict();
/** POST /api/this-computer/past-work/retry: reads what didn't come in again. */
export const PastWorkRetry = z.object({ app: AgentApp }).strict();
