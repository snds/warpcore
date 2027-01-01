import { z } from "zod";
import { TaskRepo } from "./tasks";

/**
 * A project: the root of a person's work (D17). Its folder is a name in the person's Projects folder; each
 * computer resolves it to `<home>/Projects/<folder>`. `unsorted` marks the one that holds tasks from chats in no
 * project.
 */
/** A project's glyph: a Unicron icon name ("cube", "chart--relationship"). */
export const ProjectIcon = z.string().regex(/^[a-z0-9]+(?:-{1,2}[a-z0-9]+)*$/).max(64);
/** A project's colour: one of Unicron's 12 Icon Tile swatches, or 0 for none (a neutral tile). Null is the default, picked from its id. */
export const ProjectSwatch = z.number().int().min(0).max(12);

/**
 * What a project tells the person about, as a toast (Project Settings, Notifications): a task here that
 * starts to wait on them, that and a task that finishes, or nothing. Home and the needs-you mark always show
 * what waits.
 */
export const ProjectNotify = z.enum(["needs_you", "needs_you_and_done", "nothing"]);
export type ProjectNotify = z.infer<typeof ProjectNotify>;

/**
 * Where a project's context lives (import canvas, decisions 4 and 19): its memory, handoff, artifacts and resume
 * briefs. Separate from its repos. `default` is Warpcore's own folder on the server, for when there's no Synapse;
 * `workspace` is a project folder in the person's Synapse workspace, kept relative to the workspace so each computer
 * finds it in its own copy; `folder` is any folder on a paired computer, as that computer names it.
 */
export const ContextKind = z.enum(["default", "workspace", "folder"]);
export type ContextKind = z.infer<typeof ContextKind>;

/** A workspace-relative folder: `07-projects/32-warpcore`. Never absolute, never climbing out. */
export const WorkspaceFolder = z
  .string()
  .trim()
  .min(1)
  .max(300)
  .refine((v) => !v.startsWith("/") && !/^[a-zA-Z]:/.test(v) && !v.includes("\\") && !v.includes("\0") && v.split("/").every((p) => p !== "" && p !== "." && p !== ".."), "A folder inside the workspace, like 07-projects/warpcore.");

/** A folder as a computer names it: `/Users/snds/Projects/notes` or `C:\\Users\\SNDS\\Projects\\notes`. */
export const DeviceFolder = z
  .string()
  .trim()
  .min(2)
  .max(500)
  .refine((v) => (v.startsWith("/") || /^[a-zA-Z]:[\\/]/.test(v)) && !v.includes("\0") && !v.split(/[\\/]/).includes(".."), "A full folder path on that computer.");

export const ProjectContextSetting = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("default") }).strict(),
  z.object({ kind: z.literal("workspace"), path: WorkspaceFolder }).strict(),
  z.object({ kind: z.literal("folder"), path: DeviceFolder }).strict(),
]);
export type ProjectContextSetting = z.infer<typeof ProjectContextSetting>;

/** The setting as a project carries it, and whether the person confirmed it (a found folder is asked about once). */
export const ProjectContext = z.object({ kind: ContextKind, path: z.string().nullable(), confirmed: z.boolean() });
export type ProjectContext = z.infer<typeof ProjectContext>;

/** Where a project stands, as the person sorts them. An inactive one is `archived`, whatever this says. */
export const ProjectStatus = z.enum(["active", "planning", "paused"]);
export type ProjectStatus = z.infer<typeof ProjectStatus>;

export const Project = z.object({
  id: z.string().uuid(),
  name: z.string(),
  folder: z.string(),
  unsorted: z.boolean(),
  partition: z.enum(["personal", "work"]),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  archived: z.boolean(),
  /** The person's choice, or its workspace README's `status:` until they make one. */
  status: ProjectStatus.optional(),
  /** The person's mark for it (TH.3): a Unicron icon name and one of the twelve swatches. Null: the defaults. */
  icon: ProjectIcon.nullable().optional(),
  swatch: ProjectSwatch.nullable().optional(),
  /** Pinned to the top of the sidebar, and marked unread by the person (TH.3). Opening it clears unread. */
  pinned: z.boolean().optional(),
  unread: z.boolean().optional(),
  /** The person's instructions for it (Project Settings): every chat in it reads them first. Empty: none. */
  instructions: z.string().optional(),
  /** Its repos (Project Settings, Repos and folders). New tasks here start in `defaultRepo` unless they name one. */
  repos: z.array(TaskRepo).optional(),
  defaultRepo: z.string().nullable().optional(),
  /** Whether its new tasks are filed in Linear, when the server mirrors to Linear (Project Settings, Connectors). */
  linear: z.boolean().optional(),
  /** What it tells the person about (Project Settings, Notifications). */
  notify: ProjectNotify.optional(),
  /** Skills the person gave it, by name. Every agent in it knows of them. */
  skills: z.array(z.string()).optional(),
  /** Where its context lives (Project Settings, Context). */
  context: ProjectContext.optional(),
});
export type Project = z.infer<typeof Project>;

/** At most this many repos on one project. */
export const PROJECT_REPOS_MAX = 20;
export const PROJECT_SKILLS_MAX = 30;

/** A skill's name, as its folder has it. */
export const SkillName = z.string().regex(/^[\w.-]{1,80}$/);
/** GET /api/skills: the skills in the person's workspace, to add one by hand. */
export const SkillsResponse = z.object({ skills: z.array(z.object({ name: SkillName, about: z.string() })) });
export type SkillsResponse = z.infer<typeof SkillsResponse>;
/** GET /api/skills/repo: the repo the person's workspace is kept in, where a new note or skill is written. Null: none here. */
export const SkillsRepoResponse = z.object({ repo: TaskRepo.nullable() });
export type SkillsRepoResponse = z.infer<typeof SkillsRepoResponse>;

/** The kinds of link between two projects (T7 uses them). */
export const ProjectLinkKind = z.enum(["uses", "feeds", "shares_repo", "related"]);
export type ProjectLinkKind = z.infer<typeof ProjectLinkKind>;

/** What a conversation is: one on its own or in a project, or a project's own chat. */
export const SessionKind = z.enum(["conversation", "project_chat"]);
export type SessionKind = z.infer<typeof SessionKind>;

/** The computer's own path for a project folder (D17): `<home>/Projects/<folder>`. */
export function projectPath(home: string, folder: string, separator: "/" | "\\" = "/"): string {
  return [home.replace(/[\\/]+$/, ""), "Projects", folder].join(separator);
}

const projectName = z
  .string()
  .trim()
  .min(1, "Enter a project name.")
  .max(120)
  .refine((v) => !/[\u0000-\u001f]/.test(v), "Use letters, numbers and spaces.");

/** What a project's instructions may hold: plain words, up to 10,000 characters. */
export const ProjectInstructions = z.string().max(10_000);

/** GET /api/projects */
export const ProjectsResponse = z.object({ projects: z.array(Project) });
export type ProjectsResponse = z.infer<typeof ProjectsResponse>;

/** POST /api/projects: makes one, or returns the one with that name. */
export const CreateProjectRequest = z.object({ name: projectName, partition: z.enum(["personal", "work"]).optional() }).strict();
export type CreateProjectRequest = z.infer<typeof CreateProjectRequest>;

/** PATCH /api/projects/:id. Its folder keeps its first name, so files on each computer don't move. */
export const UpdateProjectRequest = z
  .object({ name: projectName.optional(), archived: z.boolean().optional(), status: ProjectStatus.optional(), icon: ProjectIcon.nullable().optional(), swatch: ProjectSwatch.nullable().optional(), pinned: z.boolean().optional(), unread: z.boolean().optional(), instructions: ProjectInstructions.optional(),
    repos: z.array(TaskRepo).max(PROJECT_REPOS_MAX).optional(),
    defaultRepo: z.string().max(2048).nullable().optional(),
    linear: z.boolean().optional(),
    notify: ProjectNotify.optional(),
    skills: z.array(SkillName).max(PROJECT_SKILLS_MAX).optional(),
    context: ProjectContextSetting.optional(),
    /** The person answered the "use this context folder?" ask, whichever way: it isn't asked again. */
    contextConfirmed: z.literal(true).optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, "nothing to change");
export type UpdateProjectRequest = z.infer<typeof UpdateProjectRequest>;

/** GET /api/projects/:id, POST and PATCH answers. */
export const ProjectResponse = z.object({ project: Project });
export type ProjectResponse = z.infer<typeof ProjectResponse>;

/** T1.6 (B.3): a project a conversation looks like, offered once, never across the work/personal line. */
export const ProjectSuggestion = z.object({ project: Project, score: z.number(), why: z.array(z.string()) });
export type ProjectSuggestion = z.infer<typeof ProjectSuggestion>;

/** GET /api/sessions/:id/suggestions: none, one, or the top two when they're close. */
export const SuggestionsResponse = z.object({ suggestions: z.array(ProjectSuggestion) });
export type SuggestionsResponse = z.infer<typeof SuggestionsResponse>;

/** POST /api/sessions/:id/continue */
export const ContinueRequest = z.object({ projectId: z.string().uuid() }).strict();
export type ContinueRequest = z.infer<typeof ContinueRequest>;

/** Where it went: the project's chat and its "Brought in" message, and until when Undo works. */
export const ContinueResponse = z.object({ chatId: z.string().uuid(), messageId: z.string().uuid(), projectId: z.string().uuid(), undoUntil: z.string().datetime() });
export type ContinueResponse = z.infer<typeof ContinueResponse>;

/** The project's own chat, made the first time it's asked for (POST /projects/:id/chat). */
export const ProjectChatResponse = z.object({ chatId: z.string().uuid() });
export type ProjectChatResponse = z.infer<typeof ProjectChatResponse>;

/** What a context folder holds, by role. `present` is whether it's there now, where the server can look. */
export const ContextItem = z.object({ role: z.enum(["context", "handoff", "artifacts", "briefs", "agents"]), name: z.string(), present: z.boolean() });
export type ContextItem = z.infer<typeof ContextItem>;

/**
 * Whether the server can reach the folder: `here` it's on the server (the default folder, or the server's copy of
 * the workspace); `elsewhere` it's on a paired computer the server can't read; `missing` it should be here and isn't;
 * `no_workspace` it's a workspace folder and the server has no copy of the workspace.
 */
export const ContextReach = z.enum(["here", "elsewhere", "missing", "no_workspace"]);
export type ContextReach = z.infer<typeof ContextReach>;

/** A workspace folder that looks like this project's, and the reasons it does. */
export const ContextFound = z.object({ path: z.string(), why: z.array(z.string()) });
export type ContextFound = z.infer<typeof ContextFound>;

/** GET /api/projects/:id/context */
export const ProjectContextResponse = z.object({
  context: ProjectContext,
  /** How to say where it is: "Warpcore / projects/snds-apps", "workspace / 07-projects/32-warpcore". */
  shown: z.string(),
  reach: ContextReach,
  inside: z.array(ContextItem),
  /** Whether the server has a copy of the Synapse workspace to pick a project folder from. */
  workspace: z.boolean(),
  /** A workspace folder that looks like this project's, until the person answers once. */
  found: ContextFound.nullable(),
});
export type ProjectContextResponse = z.infer<typeof ProjectContextResponse>;

/** GET /api/projects/context/folders: the project folders in the server's copy of the workspace. */
/** POST /api/projects/:id/context/move: the context now, and what the move copied (decision 19). */
export const ContextMoveResponse = ProjectContextResponse.extend({ moved: z.object({ copied: z.number().int(), keptBoth: z.array(z.string()) }) });
export type ContextMoveResponse = z.infer<typeof ContextMoveResponse>;

export const WorkspaceFoldersResponse = z.object({ folders: z.array(z.string()), workspace: z.boolean() });
export type WorkspaceFoldersResponse = z.infer<typeof WorkspaceFoldersResponse>;
