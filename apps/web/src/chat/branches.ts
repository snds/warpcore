import { useEffect, useState } from "react";
import { branchMarkCopy, type BranchMarkState } from "@unicron/ui";
import type { TaskRepo } from "@warpcore/contracts";
import { GitHubRepoName, RepoBranches, type RepoBranch } from "@warpcore/contracts/this-computer";
import { counted } from "../shell/format";
import { onThisComputer } from "../shell/projects";
import { useViewer } from "../shell/status";
import { apiRequest } from "./api";

const FRESH_MS = 60_000;
const kept = new Map<string, { at: number; read: Promise<RepoBranches | null>; answer?: RepoBranches | null }>();

/** A repo as GitHub names it, `ana/site`. Null for one that's somewhere else. */
export const githubName = (remote: string): string | null => {
  const name = /^https:\/\/github\.com\/(.+?)(?:\.git)?\/?$/i.exec(remote.trim())?.[1] ?? "";
  return GitHubRepoName.safeParse(name).success ? name : null;
};

function ask(repo: string) {
  const had = kept.get(repo);
  if (had && Date.now() - had.at < FRESH_MS) return had;
  // The last answer stands until the new one comes, so a mark never blinks.
  const next = { at: Date.now(), answer: had?.answer, read: apiRequest(RepoBranches, `/this-computer/tools/branches?repo=${encodeURIComponent(repo)}`).catch(() => null) };
  void next.read.then((answer) => void (next.answer = answer ?? next.answer));
  kept.set(repo, next);
  return next;
}

/** A repo's branches, from the desktop app. Null while they load, and wherever nothing can say. */
export function useBranches(repo: TaskRepo | null): RepoBranches | null {
  const here = onThisComputer(useViewer());
  const name = here && repo ? githubName(repo.remote) : null;
  const [, again] = useState(0);
  useEffect(() => {
    if (!name) return;
    let live = true;
    const read = () => void ask(name).read.then(() => live && again((n) => n + 1));
    read();
    const back = () => document.visibilityState === "visible" && read();
    document.addEventListener("visibilitychange", back);
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", back);
    };
  }, [name]);
  return name ? (kept.get(name)?.answer ?? null) : null;
}

/** Where a branch stands, for its mark, when only its name is known: `main` by its usual names. */
export const standing = (name: string, branches: RepoBranches | null): BranchMarkState =>
  branches?.branches.find((it) => it.name === name)?.state ?? (name === (branches?.main ?? "main") || (!branches && name === "master") ? "main" : "branch");

const day = (at: string) => {
  const then = new Date(at);
  const days = (Date.now() - then.getTime()) / 86_400_000;
  return days < 6 ? then.toLocaleDateString("en-US", { weekday: "long" }) : then.toLocaleDateString("en-US", { month: "short", day: "numeric" });
};

/** A branch's state in a few words: `Pull request open`, `4 commits behind`, `Merged Tuesday`. Nothing for a plain one. */
export function standingWords(it: RepoBranch): string | null {
  switch (it.state) {
    case "main":
    case "branch":
      return null;
    case "behind":
      return `${counted(it.behind, "commit")} behind`;
    case "unpushed":
      return it.ahead > 0 ? `${counted(it.ahead, "commit")} not on GitHub yet` : branchMarkCopy.unpushed;
    case "merged":
    case "closed":
      return it.pull?.endedAt ? `${branchMarkCopy[it.state]} ${day(it.pull.endedAt)}` : branchMarkCopy[it.state];
    default:
      return branchMarkCopy[it.state];
  }
}
