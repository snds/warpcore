import { useEffect, useState } from "react";
import { Banner, Button, Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Skeleton, TextField } from "@unicron/ui";
import type { LogPart, SetupHost } from "./host";

/** Report a problem: the person sees everything that would be sent, with names and keys already gone. */
export function ReportDialog({ host, versions, onClose }: { host: SetupHost; versions: string; onClose: () => void }) {
  const [note, setNote] = useState("");
  const [log, setLog] = useState<LogPart[] | null>(null);
  const [failed, setFailed] = useState<"log" | "open" | null>(null);

  useEffect(() => {
    let current = true;
    host.log().then(
      (parts) => current && setLog(parts),
      () => {
        if (!current) return;
        setLog([]);
        setFailed("log");
      },
    );
    return () => {
      current = false;
    };
  }, [host]);

  const send = () => host.report(note).then(onClose, () => setFailed("open"));

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()} closeOnOutsideClick={false}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Report a problem</DialogTitle>
          <DialogDescription>GitHub opens with the report filled in. Nothing is sent until you post it there.</DialogDescription>
        </DialogHeader>
        <DialogBody>
          <div className="flex flex-col gap-4">
            <TextField label="What were you doing? (optional)" multiline minRows={2} maxRows={6} value={note} onChange={(event) => setNote(event.target.value)} />
            <section aria-label="What's in the report" className="flex flex-col gap-2">
              <h3 className="type-label">What&apos;s in the report</h3>
              {log === null ? (
                <Skeleton variant="row" />
              ) : (
                <pre tabIndex={0} aria-label="Log" className="type-code-inline max-h-48 overflow-auto rounded-lg bg-surface-selected p-3 whitespace-pre-wrap">
                  {log.length === 0
                    ? "Nothing logged."
                    : log.map((part, at) =>
                        part.removed ? (
                          <mark key={at} className="rounded-sm bg-warning/20 px-0.5 text-text-body">
                            {part.text}
                          </mark>
                        ) : (
                          <span key={at}>{part.text}</span>
                        ),
                      )}
                </pre>
              )}
              <p className="type-caption text-text-secondary">Marked parts were taken out: home folder, names and keys. {versions}</p>
            </section>
            {failed && (
              <Banner
                tone="critical"
                size="compact"
                title={failed === "log" ? "The log couldn't be read." : "Your browser didn't open."}
                body={failed === "log" ? "You can still report without it." : "Try again."}
              />
            )}
          </div>
        </DialogBody>
        <DialogFooter>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => void send()} disabled={log === null}>
            Open issue
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
