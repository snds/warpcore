import { useEffect, useState } from "react";
import { AdaptiveDialog, Button, EmptyState, Icon, ListRow, Skeleton } from "@unicron/ui";
import type { FoundComputer } from "@warpcore/contracts";
import { api } from "../../chat/api";
import { wordsFor } from "./words";

/** What each kind of model server is called on a row. */
const KIND_NAME: Record<FoundComputer["kind"], string> = { ollama: "Ollama", lmstudio: "LM Studio" };

/** A found computer's name in the form: what runs there, and where. */
export const foundLabel = (found: FoundComputer) => `${KIND_NAME[found.kind]} on ${found.host}`.slice(0, 60);

const modelsMeta = (found: FoundComputer) => (found.models.length === 0 ? "No models yet" : found.models.length === 1 ? found.models[0]! : `${found.models[0]} and ${found.models.length - 1} more`);

/**
 * Look for computers (Settings review, Add board): the server looks on the home network for Ollama
 * and LM Studio, and lists what answered, with its models. Picking one opens the endpoint form with
 * its name and address filled in. Nothing found says what to check, and offers the address form.
 */
export function LookForComputers({ open, onClose, onPick, onByAddress }: { open: boolean; onClose: () => void; onPick: (found: FoundComputer) => void; onByAddress: () => void }) {
  const [state, setState] = useState<{ kind: "looking" } | { kind: "found"; found: FoundComputer[] } | { kind: "failed"; words: string }>({ kind: "looking" });
  const [tries, setTries] = useState(0);

  useEffect(() => {
    if (!open) return;
    let current = true;
    setState({ kind: "looking" });
    api.scanForComputers().then(
      ({ found }) => current && setState({ kind: "found", found }),
      (err) => current && setState({ kind: "failed", words: wordsFor(err) }),
    );
    return () => {
      current = false;
    };
  }, [open, tries]);

  const again = () => setTries((n) => n + 1);

  return (
    <AdaptiveDialog
      open={open}
      onOpenChange={(next) => !next && onClose()}
      size="form"
      title="Look for computers"
      description="Ollama and LM Studio on your network."
      footer={
        <>
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" variant="secondary" disabled={state.kind === "looking"} onClick={again}>
            Look again
          </Button>
        </>
      }
    >
      {state.kind === "looking" ? (
        <div aria-busy="true" aria-label="Looking on your network" className="flex flex-col gap-5 py-2">
          <Skeleton variant="row" />
          <Skeleton variant="row" />
        </div>
      ) : state.kind === "failed" ? (
        <p role="alert" className="type-caption text-critical-text">
          {state.words}
        </p>
      ) : state.found.length === 0 ? (
        <EmptyState
          title="No computers found."
          body="Open Ollama or LM Studio on the computer, and let it take connections from your network."
          actionLabel="Add by address"
          onAction={onByAddress}
        />
      ) : (
        <ul role="list" aria-label="Found on your network">
          {state.found.map((found) => (
            <ListRow
              key={found.baseUrl}
              render={<li />}
              data-found={found.baseUrl}
              leading={<Icon name="laptop" />}
              title={foundLabel(found)}
              meta={modelsMeta(found)}
              onClick={() => onPick(found)}
            />
          ))}
        </ul>
      )}
    </AdaptiveDialog>
  );
}
