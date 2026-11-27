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

export const Project = z.object({
  id: z.string().uuid(),
  name: z.string(),
  folder: z.string(),
  unsorted: z.boolean(),
  partition: z.enum(["personal", "work"]),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  archived: z.boolean(),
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
});
export type Project = z.infer<typeof Project>;

/** At most this many repos on one project. */
export const PROJECT_REPOS_MAX = 20;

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
  .min(1, "A project needs a name.")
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
  .object({ name: projectName.optional(), archived: z.boolean().optional(), icon: ProjectIcon.nullable().optional(), swatch: ProjectSwatch.nullable().optional(), pinned: z.boolean().optional(), unread: z.boolean().optional(), instructions: ProjectInstructions.optional(),
    repos: z.array(TaskRepo).max(PROJECT_REPOS_MAX).optional(),
    defaultRepo: z.string().max(2048).nullable().optional(),
    linear: z.boolean().optional(),
    notify: ProjectNotify.optional(),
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
