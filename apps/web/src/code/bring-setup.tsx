import { useCallback, useEffect, useState } from "react";
import { Button, Checkbox, Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle, FieldRow, Progress, SegmentedToggle, SegmentedToggleItem } from "@unicron/ui";
import type { EditorSetups, SetupApp, SetupPart } from "@warpcore/contracts/this-computer";
import { z } from "zod";
import { apiRequest, wordsFor } from "../chat/api";

const count = z.number().int().nonnegative();
const Setups: z.ZodType<EditorSetups> = z.object({
  setups: z.array(z.object({ app: z.enum(["vscode", "grok"]), usedAt: z.string().nullable(), has: z.object({ settings: count, shortcuts: count, snippets: count, extensions: count }) })),
  adding: z.object({ done: count, of: count }).nullable(),
  missing: z.array(z.string()),
});
export const readSetups = () => apiRequest(Setups, "/this-computer/editor/setups");

const APP: Record<SetupApp, string> = { vscode: "VS Code", grok: "Grok Build" };
const PART: Record<SetupPart, string> = { settings: "Settings", shortcuts: "Shortcuts", snippets: "Snippets", extensions: "Extensions" };
const PARTS = Object.keys(PART) as SetupPart[];
const ASK_MS = 1_000;

/** Brings a setup into code mode from the editor they already use here. The one used last is picked. */
export function BringSetup({ found, onClose }: { found: EditorSetups["setups"]; /** `brought`: something came over, so a window that's open should start again. */ onClose: (brought: boolean) => void }) {
  const [app, setApp] = useState(found[0]!.app);
  const [without, setWithout] = useState<ReadonlySet<SetupPart>>(new Set());
  const [step, setStep] = useState<"pick" | "adding" | "missing">("pick");
  const [now, setNow] = useState<EditorSetups | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const { has } = found.find((it) => it.app === app)!;
  const parts = PARTS.filter((it) => has[it] > 0 && !without.has(it));

  const heard = useCallback(
    (next: EditorSetups) => {
      setNow(next);
      if (next.adding) setStep("adding");
      else if (next.missing.length) setStep("missing");
      else onClose(true);
    },
    [onClose],
  );
  useEffect(() => {
    if (step !== "adding") return;
    const timer = setInterval(() => void readSetups().then(heard, () => undefined), ASK_MS);
    return () => clearInterval(timer);
  }, [heard, step]);
  const bring = () => {
    setBusy(true);
    setProblem(null);
    apiRequest(Setups, "/this-computer/editor/setups", { app, parts })
      .then(heard, (error: unknown) => setProblem(wordsFor(error)))
      .finally(() => setBusy(false));
  };
  const title = step === "missing" ? "Not available here" : found.length > 1 ? "Bring your setup from" : `Bring your ${APP[app]} setup?`;
  return (
    <Dialog open onOpenChange={(open) => !open && onClose(step !== "pick")}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <DialogBody>
          {step === "adding" && now?.adding ? (
            <div className="flex flex-col gap-3 text-body">
              <Progress aria-label="Adding extensions" value={(100 * now.adding.done) / now.adding.of} />
              <span aria-hidden="true">Adding extensions</span>
            </div>
          ) : step === "missing" ? (
            <ul className="flex flex-col gap-2 text-body">
              {now?.missing.map((it) => (
                <li key={it} className="wrap-anywhere">
                  {it}
                </li>
              ))}
            </ul>
          ) : (
            <div className="flex flex-col gap-4">
              {found.length > 1 && (
                <SegmentedToggle aria-label="Bring your setup from" value={app} onValueChange={(next) => setApp(found.find((it) => it.app === next)?.app ?? app)}>
                  {found.map((it) => (
                    <SegmentedToggleItem key={it.app} value={it.app}>
                      {APP[it.app]}
                    </SegmentedToggleItem>
                  ))}
                </SegmentedToggle>
              )}
              <div className="flex flex-col gap-3">
                {PARTS.filter((it) => has[it] > 0).map((it) => (
                  <label key={it} className="flex items-center gap-3 text-body">
                    <Checkbox
                      checked={!without.has(it)}
                      onCheckedChange={(on) => {
                        const next = new Set(without);
                        if (on) next.delete(it);
                        else next.add(it);
                        setWithout(next);
                      }}
                    />
                    {PART[it]}
                    <span className="ms-auto text-text-secondary">{has[it]}</span>
                  </label>
                ))}
              </div>
              {problem && (
                <p role="alert" className="type-caption text-critical-text">
                  {problem}
                </p>
              )}
            </div>
          )}
        </DialogBody>
        <DialogFooter>
          {step === "pick" ? (
            <>
              <Button variant="ghost" onClick={() => onClose(false)}>
                Not now
              </Button>
              <Button loading={busy} disabled={parts.length === 0} onClick={bring}>
                Bring over
              </Button>
            </>
          ) : (
            <Button onClick={() => onClose(true)}>{step === "adding" ? "Close" : "Done"}</Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const OFFERED = "warpcore.code.setup-offered";

/** The first time code mode opens, it offers the setup they already have. Once, whatever they say: Settings has it after. */
export function OfferSetup({ onBrought }: { onBrought: () => void }) {
  const [found, setFound] = useState<EditorSetups["setups"]>([]);
  useEffect(() => {
    if (localStorage.getItem(OFFERED)) return;
    let live = true;
    readSetups().then(
      (it) => live && setFound(it.setups),
      () => undefined,
    );
    return () => void (live = false);
  }, []);
  const close = useCallback(
    (brought: boolean) => {
      localStorage.setItem(OFFERED, "yes");
      setFound([]);
      if (brought) onBrought();
    },
    [onBrought],
  );
  return found.length ? <BringSetup found={found} onClose={close} /> : null;
}

/** In Settings, for later. Nothing where there's no other editor. */
export function BringSetupRow() {
  const [found, setFound] = useState<EditorSetups["setups"]>([]);
  const [open, setOpen] = useState(false);
  useEffect(() => void readSetups().then((it) => setFound(it.setups), () => undefined), []);
  const close = useCallback(() => setOpen(false), []);
  if (!found.length) return null;
  return (
    <FieldRow
      label="From another editor"
      action={
        <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>
          Bring over
        </Button>
      }
    >
      <span className="type-ui text-text-body">{found.map((it) => APP[it.app]).join(", ")}</span>
      {open && <BringSetup found={found} onClose={close} />}
    </FieldRow>
  );
}
