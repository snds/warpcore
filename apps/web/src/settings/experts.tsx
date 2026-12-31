import { Banner, Button, DropdownMenuItem, Icon, ListRow, Skeleton } from "@unicron/ui";
import { EXPERTS, type ExpertId } from "@warpcore/contracts";
import type { OwnExpert } from "@warpcore/contracts/project-asks";
import { useEffect, useState } from "react";
import { wordsFor } from "../chat/api";
import { expertIn, OWN_ICON } from "../chat/expert-icons";
import { ExpertEditor, useChangeExperts } from "../chat/expert-editor";
import { loadOwnExperts } from "../chat/own-experts";

const DOES: Record<ExpertId, string> = {
  design: "How it works, looks, and reads",
  front_end: "What people see and press, in code",
  back_end: "Servers, data, and signing in",
  checker: "The last pass. Fixes small polish only",
  general: "Small jobs that need no expert",
};
/** Settings › Experts (agent roles canvas, "Experts in Settings"): one list for every project. Warpcore's own can't be changed; the person's can. */
export function ExpertSettings() {
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const [problem, setProblem] = useState<string | null>(null);
  const [open, setOpen] = useState<OwnExpert | "new" | null>(null);
  const { own, put, remove } = useChangeExperts(setProblem);
  useEffect(() => {
    let live = true;
    loadOwnExperts().then(
      () => live && setState("ready"),
      (err: unknown) => live && (setState("failed"), setProblem(wordsFor(err))),
    );
    return () => {
      live = false;
    };
  }, []);
  return (
    <div className="flex flex-col gap-3">
      {problem && <Banner tone="critical" size="compact" body={problem} />}
      <ul role="list" aria-label="Experts" className="flex flex-col gap-3">
        {EXPERTS.map((it) => (
          <ListRow key={it.id} role="listitem" leading={<Icon name={expertIn(it.id)!.icon} />} title={it.name} detail={DOES[it.id]} />
        ))}
        {own
          .filter((it) => !it.removed)
          .map((it) => (
            <ListRow
              key={it.id}
              role="listitem"
              leading={<Icon name={OWN_ICON} />}
              title={it.name}
              detail={it.covers}
              menuLabel="More"
              menu={
                <>
                  <DropdownMenuItem onClick={() => setOpen(it)}>
                    <Icon name="edit" />
                    Change
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => void remove(it)}>
                    <Icon name="trash-can" />
                    Remove
                  </DropdownMenuItem>
                </>
              }
            />
          ))}
      </ul>
      {state === "loading" && <Skeleton variant="row" />}
      <div>
        <Button variant="secondary" size="sm" disabled={state !== "ready"} onClick={() => setOpen("new")}>
          Add an expert
        </Button>
      </div>
      {open && (
        <ExpertEditor
          key={open === "new" ? "new" : open.id}
          expert={open === "new" ? null : open}
          onClose={() => setOpen(null)}
          onSaved={(it) => {
            put(it);
            setOpen(null);
          }}
        />
      )}
    </div>
  );
}
