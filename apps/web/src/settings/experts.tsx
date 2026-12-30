import { AdaptiveDialog, Banner, Button, DropdownMenuItem, Icon, ListRow, Skeleton, TextField } from "@unicron/ui";
import { EXPERTS, type ExpertId } from "@warpcore/contracts";
import { OwnExpertResponse, type OwnExpert, type SaveExpertRequest } from "@warpcore/contracts/project-asks";
import { useEffect, useId, useState } from "react";
import { apiRequest, wordsFor } from "../chat/api";
import { expertIn, OWN_ICON } from "../chat/expert-icons";
import { loadOwnExperts, putOwnExperts, useOwnExperts } from "../chat/own-experts";
import { useUndoToast } from "../shell/toasts";

const DOES: Record<ExpertId, string> = {
  design: "How it works, looks, and reads",
  front_end: "What people see and press, in code",
  back_end: "Servers, data, and signing in",
  checker: "The last pass. Fixes small polish only",
  general: "Small jobs that need no expert",
};
const save = (it: SaveExpertRequest, id?: string) => apiRequest(OwnExpertResponse, id ? `/experts/${id}` : "/experts", it, id ? "PUT" : undefined).then((r) => r.expert);
const given = ({ name, covers, words }: OwnExpert): SaveExpertRequest => ({ name, covers, words });

/** Settings › Experts (agent roles canvas, "Experts in Settings"): one list for every project. Warpcore's own can't be changed; the person's can. */
export function ExpertSettings() {
  const own = useOwnExperts();
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const [problem, setProblem] = useState<string | null>(null);
  const [open, setOpen] = useState<OwnExpert | "new" | null>(null);
  const offerUndo = useUndoToast();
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
  const put = (it: OwnExpert, all = own) => putOwnExperts(all.some((one) => one.id === it.id) ? all.map((one) => (one.id === it.id ? it : one)) : [...all, it]);
  const attempt = async (run: () => Promise<OwnExpert>) => {
    setProblem(null);
    try {
      put(await run());
      return true;
    } catch (err) {
      setProblem(wordsFor(err));
      return false;
    }
  };
  const remove = async (it: OwnExpert) => {
    if (await attempt(() => apiRequest(OwnExpertResponse, `/experts/${it.id}/remove`, {}).then((r) => r.expert))) offerUndo({ what: `Removed ${it.name}`, undo: () => void attempt(() => save(given(it), it.id)) });
  };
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
        <Editor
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

function Editor({ expert, onClose, onSaved }: { expert: OwnExpert | null; onClose: () => void; onSaved: (it: OwnExpert) => void }) {
  const [name, setName] = useState(expert?.name ?? "");
  const [covers, setCovers] = useState(expert?.covers ?? "");
  const [words, setWords] = useState(expert?.words ?? "");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const formId = useId();
  const ready = name.trim() !== "" && covers.trim() !== "";
  const submit = async () => {
    setBusy(true);
    setProblem(null);
    try {
      onSaved(await save({ name, covers, words }, expert?.id));
    } catch (err) {
      setProblem(wordsFor(err));
      setBusy(false);
    }
  };
  return (
    <AdaptiveDialog
      open
      onOpenChange={(next) => !next && !busy && onClose()}
      size="form"
      title={expert ? expert.name : "Add an expert"}
      footer={
        <>
          <Button variant="secondary" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form={formId} loading={busy} disabled={!ready} focusableWhenDisabled>
            {expert ? "Save" : "Add"}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (ready && !busy) void submit();
        }}
      >
        <TextField label="Name" value={name} maxLength={40} disabled={busy} autoComplete="off" onChange={(event) => setName(event.target.value)} />
        <TextField label="Good at" value={covers} maxLength={200} disabled={busy} autoComplete="off" placeholder="Music, effects, and how they mix" onChange={(event) => setCovers(event.target.value)} />
        <TextField multiline maxRows={12} label="Instructions" value={words} maxLength={8_000} disabled={busy} onChange={(event) => setWords(event.target.value)} />
        {problem && <Banner tone="critical" size="compact" body={problem} />}
      </form>
    </AdaptiveDialog>
  );
}
