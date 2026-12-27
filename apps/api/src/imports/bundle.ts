import type { WorkGuess } from "./work-check";

/**
 * What any source hands the importer (import canvas, decision 8): one importer, a small adapter per source. Every
 * adapter turns its source into this, and the importer only ever reads this.
 */
export type ImportSourceKind = "claude" | "claude-code" | "codex";
/** `agents`: Claude Code and Codex in one import, as they came until 2026-12. */
export type StoredSource = ImportSourceKind | "agents";
/** The app a chat was in. */
export type ChatSource = ImportSourceKind;
/** What to call each source to a person. */
export const SOURCE_NAME: Record<ImportSourceKind, string> = { claude: "Claude", "claude-code": "Claude Code", codex: "Codex" };

export type ImportMessage = { role: "user" | "assistant"; text: string; at: string | null };

/** An artifact at its latest version only (agreed 2026-11-28): older versions stay in the source app. */
export type ImportArtifact = {
  sourceId: string;
  title: string;
  /** What it is, as the source says it: `text/html`, `application/vnd.ant.react`, `text/markdown`, `image/svg+xml`. */
  type: string;
  /** Its file: a name with the right extension, and its text. */
  file: { name: string; text: string };
  updatedAt: string | null;
  /** The chat that made it. */
  chatSourceId: string;
};

export type ImportChat = {
  sourceId: string;
  title: string;
  createdAt: string | null;
  updatedAt: string | null;
  /** The source's project, when the source says. Null: a loose chat, for Suggest projects or the Chats list. */
  projectSourceId: string | null;
  messages: ImportMessage[];
  /** Where it opens in the source app, if it has an address. */
  url: string | null;
  /** The app it was in, when the import holds more than one; the import's own source otherwise. */
  app?: ChatSource;
};

export type ImportProject = {
  sourceId: string;
  name: string;
  description: string;
  /** The source's project instructions: they become the project's (decision 7). */
  instructions: string;
  /** Knowledge files: they go to `files/` in the context folder (decision 7). */
  files: { name: string; text: string }[];
  createdAt: string | null;
  updatedAt: string | null;
  /** The repo or folder an agent app worked in; a project of the source's own otherwise. */
  kind?: "repo" | "folder";
  /** The repo's address, for the project it makes. */
  repo?: { remote: string; baseRef: string };
  /** Whose it is, when the source knows better than the words in it. */
  work?: WorkGuess;
};

export type ImportBundle = {
  source: ImportSourceKind;
  projects: ImportProject[];
  chats: ImportChat[];
  artifacts: ImportArtifact[];
  /** What couldn't be read, each in a few words. A bad item never stops the rest (decision 12). */
  skipped: string[];
  /** Chats that are there and couldn't be read: kept with the import, to try again. */
  broken?: { sourceId: string; title: string; error: string }[];
};
