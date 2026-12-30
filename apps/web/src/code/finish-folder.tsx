import { useCallback, useEffect, useState } from "react";
import { Button, buttonVariants, Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle, DropdownMenuItem, Icon, RadioGroup, RadioRow, SplitButton } from "@unicron/ui";
import type { FinishHow, FinishResponse, FolderWork } from "@warpcore/contracts/this-computer";
import { z } from "zod";
import { apiRequest, wordsFor } from "../chat/api";
import { FINISH, readFinishWith, saveFinishWith, WAYS } from "./finish-with";
import { Problem, SAVES_MS } from "./finish";

const count = z.number().int().nonnegative();
const web = z.string().url().startsWith("https://").nullable();
const Work: z.ZodType<FolderWork> = z.object({ branch: z.string().nullable(), base: z.string(), changed: count, ahead: count, unsent: count, pull: web });
const Finished: z.ZodType<FinishResponse> = z.object({ url: web, work: Work.nullable() });
const LOOK_MS = 3_000;

/** Whether there's something for each way to do. */
const can = (work: FolderWork, how: FinishHow) => work.changed > 0 || (how === "commit" ? false : how === "commit_push" || work.pull ? work.unsent > 0 : work.ahead > 0);

/** Finishes work in the person's own folder, their way: a pull request, a commit, or a commit that's pushed. */
export function FinishFolder({ repo, shown }: { repo: string; shown: boolean }) {
  const [work, setWork] = useState<FolderWork | null>(null);
  const [with_, setWith] = useState(readFinishWith);
  const [asking, setAsking] = useState<FinishHow | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const look = useCallback(() => apiRequest(Work, `/this-computer/editor/work?repo=${encodeURIComponent(repo)}`), [repo]);
  useEffect(() => {
    if (!shown || busy) return;
    // Settings may have changed it since.
    setWith(readFinishWith());
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    const go = async () => {
      const now = await look().catch(() => null);
      if (!live) return;
      if (now) setWork(now);
      timer = setTimeout(() => void go(), LOOK_MS);
    };
    void go();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [busy, look, shown]);

  if (!work?.branch) return null;
  const finish = async (how: FinishHow) => {
    setBusy(true);
    setProblem(null);
    await new Promise((done) => setTimeout(done, SAVES_MS));
    try {
      const { work: next } = await apiRequest(Finished, "/this-computer/editor/finish", { repo, how });
      if (next) setWork(next);
    } catch (error) {
      setProblem(wordsFor(error));
    } finally {
      setBusy(false);
    }
  };
  // An open pull request is the way it's being finished already: more work goes into it.
  const first = work.pull ? "pull_request" : (with_ ?? "pull_request");
  const word = (how: FinishHow) => (how === "pull_request" && work.pull ? "Update pull request" : FINISH[how]);
  if (work.pull && !busy && !can(work, "pull_request"))
    return (
      <a className={buttonVariants({ variant: "secondary", size: "sm" })} href={work.pull} target="_blank" rel="noreferrer">
        View pull request
        <Icon name="launch" data-icon="inline-end" />
      </a>
    );
  const others = WAYS.filter((how) => how !== first);
  const none = !WAYS.some((how) => can(work, how));
  return (
    <>
      <Problem words={problem} />
      <SplitButton
        size="sm"
        loading={busy}
        disabled={none || !can(work, first)}
        menuDisabled={none}
        onClick={() => (with_ || work.pull ? void finish(first) : setAsking(first))}
        menuLabel="Other ways to finish"
        menuProps={{ width: "auto" }}
        menu={others.map((how) => (
          <DropdownMenuItem key={how} disabled={!can(work, how)} onClick={() => void finish(how)}>
            {word(how)}
          </DropdownMenuItem>
        ))}
      >
        {word(first)}
      </SplitButton>
      <Dialog open={asking !== null} onOpenChange={(open) => !open && setAsking(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>How do you like to finish?</DialogTitle>
          </DialogHeader>
          <DialogBody>
            <RadioGroup aria-label="How do you like to finish?" value={asking ?? first} onValueChange={(next) => setAsking(WAYS.find((how) => how === next) ?? first)}>
              {WAYS.map((how, at) => (
                <RadioRow key={how} value={how} label={FINISH[how]} rule={at ? "top" : "none"} disabled={!can(work, how)} />
              ))}
            </RadioGroup>
          </DialogBody>
          <DialogFooter>
            {[false, true].map((always) => (
              <Button
                key={String(always)}
                variant={always ? "default" : "ghost"}
                onClick={() => {
                  const how = asking ?? first;
                  // Asked once: "just this time" leaves the usual one as it was.
                  const usual = always ? how : "pull_request";
                  saveFinishWith(usual);
                  setWith(usual);
                  setAsking(null);
                  void finish(how);
                }}
              >
                {always ? "Always do this" : "Just this time"}
              </Button>
            ))}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
