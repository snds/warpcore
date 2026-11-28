import { createHash } from "node:crypto";
import { join } from "node:path";
import type { BrainProvider, Identity } from "@warpcore/contracts";
import type { ProjectStore } from "../projects/store";
import { createLiteBrain } from "./lite";
import { createRemoteBrain } from "./remote";

/** A person's folder name on the server: a hash of their Access subject, so it says nothing about who they are. */
export const personFolder = (sub: string) => createHash("sha256").update(sub).digest("hex").slice(0, 32);

export type Brains = {
  /** The person's own brain: their notes and their projects' notes, never anyone else's. */
  for: (identity: Identity) => BrainProvider;
};

/**
 * The server's copy of each person's notes (T2.3, D19), one folder each under `dir`. A folder's name is a hash of the
 * person's Access subject, so it says nothing about who they are. Inside it is the lite brain's layout: `workspace/`
 * and a folder per project, as in their Projects folder on a computer. Syncing those folders with each computer comes
 * with the desktop shell (T4); until then this copy is the one the web and the phone read and write.
 *
 * With `own` set (T2.5, D20), everyone's brain is that web service instead, and it's told who by the same hash.
 */
export function createBrains(dir: string | null, projects: ProjectStore, own: { url: string; token: string } | null = null): Brains {
  const cache = new Map<string, BrainProvider>();
  return {
    for(identity) {
      const found = cache.get(identity.sub);
      if (found) return found;
      const folder = personFolder(identity.sub);
      const theirProjects = async () => (await projects.list(identity.sub, { archived: true })).map((p) => ({ id: p.id, folder: p.folder }));
      if (own) {
        const remote = createRemoteBrain({ ...own, person: folder, projects: theirProjects });
        cache.set(identity.sub, remote);
        return remote;
      }
      if (!dir) throw new Error("brains: no notes folder and no brain service");
      // Synapse names a blank workspace's seed `<handle>-blank` (D18); the handle is the email's name, kept plain.
      const handle = identity.email.split("@")[0]!.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "me";
      const brain = createLiteBrain({
        root: join(dir, folder),
        seed: `${handle}-blank`,
        projects: theirProjects,
      });
      cache.set(identity.sub, brain);
      return brain;
    },
  };
}
