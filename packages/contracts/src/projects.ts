import { z } from "zod";

/**
 * A project: the root of a person's work (D17). Its folder is a name in the person's Projects folder; each
 * computer resolves it to `<home>/Projects/<folder>`. `unsorted` marks the one that holds tasks from chats in no
 * project.
 */
export const Project = z.object({
  id: z.string().uuid(),
  name: z.string(),
  folder: z.string(),
  unsorted: z.boolean(),
  partition: z.enum(["personal", "work"]),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  archived: z.boolean(),
});
export type Project = z.infer<typeof Project>;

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
