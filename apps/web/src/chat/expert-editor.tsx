import { AdaptiveDialog, Banner, Button, TextField } from "@unicron/ui";
import { OwnExpertResponse, type OwnExpert, type SaveExpertRequest } from "@warpcore/contracts/project-asks";
import { useId, useState } from "react";
import { apiRequest, wordsFor } from "./api";
import { putOwnExperts, useOwnExperts } from "./own-experts";
import { useUndoToast } from "../shell/toasts";

const save = (it: SaveExpertRequest, id?: string) => apiRequest(OwnExpertResponse, id ? `/experts/${id}` : "/experts", it, id ? "PUT" : undefined).then((r) => r.expert);
const given = ({ name, covers, words }: OwnExpert): SaveExpertRequest => ({ name, covers, words });

/** Puts one in the list everything shows, and removes one, with a way back. */
export function useChangeExperts(onProblem: (words: string | null) => void) {
  const own = useOwnExperts();
  const offerUndo = useUndoToast();
  const put = (it: OwnExpert) => putOwnExperts(own.some((one) => one.id === it.id) ? own.map((one) => (one.id === it.id ? it : one)) : [...own, it]);
  const attempt = async (run: () => Promise<OwnExpert>) => {
    onProblem(null);
    try {
      put(await run());
      return true;
    } catch (err) {
      onProblem(wordsFor(err));
      return false;
    }
  };
  const remove = async (it: OwnExpert) => {
    if (await attempt(() => apiRequest(OwnExpertResponse, `/experts/${it.id}/remove`, {}).then((r) => r.expert))) offerUndo({ what: `Removed ${it.name}`, undo: () => void attempt(() => save(given(it), it.id)) });
  };
  return { own, put, remove };
}

/** Adds one, or changes one, in place. */
export function ExpertEditor({ expert, onClose, onSaved }: { expert: OwnExpert | null; onClose: () => void; onSaved: (it: OwnExpert) => void }) {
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
        {expert && expert.skills.length > 0 && (
          <div className="flex flex-col gap-2">
            <p className="type-ui-emphasis text-text-body">Skills</p>
            <p className="type-ui wrap-anywhere text-text-secondary">{expert.skills.join(", ")}</p>
          </div>
        )}
        {problem && <Banner tone="critical" size="compact" body={problem} />}
      </form>
    </AdaptiveDialog>
  );
}
