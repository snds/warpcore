import type { BrainNotesResponse, RecentItem } from "@warpcore/contracts";
import { backend, forget, inTurn, keepNewest, quietly, type Index } from "../chat/offline-store";

/** Projects whose notes are kept while Keep offline is off, the person's own workspace counted as one. */
export const KEPT_NOTES = 5;

type Notes = { read: BrainNotesResponse; name: string | null };

/** The notes a device keeps to read with no connection. Apart from the chats' half, so the first load stays light. */
export const offlineNotes = {
  /** A project's notes, or the person's own (`me`), and the project's name. */
  keepNotes: (project: string, read: BrainNotesResponse, name: string | null) => quietly(() => inTurn(() => keepNewest("notes:", "notes-index", KEPT_NOTES, project, { read, name } satisfies Notes))),
  notes: (project: string) => quietly(() => backend.get<Notes>(`notes:${project}`)),
  /** The project is gone, or isn't this person's any more. */
  forgetNotes: (project: string) => quietly(() => inTurn(() => forget("notes:", "notes-index", project))),
  /** Home's "Recently changed". Offline, only the notes kept here can open, so only they're given back. */
  keepRecent: (items: RecentItem[]) => quietly(() => backend.set("recent", items)),
  recent: () =>
    quietly(async () => {
      const [items = [], index] = await Promise.all([backend.get<RecentItem[]>("recent"), backend.get<Index>("notes-index")]);
      return items.filter((i) => i.itemId && index?.ids.includes(i.projectId ?? "me"));
    }),
};
