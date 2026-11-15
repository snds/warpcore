import { useId, useState } from "react";
import { AdaptiveDialog, Banner, Button, Field, FieldDescription, FieldLabel, FilterChip, FilterChipGroup, TextField } from "@unicron/ui";
import type { DocKind, Session } from "@warpcore/contracts";
import { DOC_WORDS } from "../canvas/canvases";
import { api, ApiFailure } from "../chat/api";
import { useConversation } from "../chat/conversation-state";
import { docPath } from "../chat/route";
import { ChatPicker } from "../shell/chat-picker";
import { navigate } from "../shell/navigation";
import { markFresh } from "./doc-layers";

const wordsFor = (err: unknown) => (err instanceof ApiFailure ? err.message : "That didn't go through. Check your connection and try again.");

const KIND_HELP: Record<DocKind, string> = {
  canvas: "Shared work, for you and models to edit together.",
  note: "Yours. A model sees it only if you add it to a message.",
};
const CREATE: Record<DocKind, string> = { canvas: "Create canvas", note: "Create note" };

/**
 * New doc, from anywhere (Warpcore U-16): a title, which may be left empty; the kind, a canvas or a
 * note; and the chat, since a doc always belongs to one: the chat that's open or the newest one, or
 * "New chat", which is made first and named after the doc. The new doc opens at its own
 * address, ready to type in.
 *
 * Cancel empties the form. Closed any other way, what was typed is still there when it opens again.
 */
export function NewDocLayer({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const formId = useId();
  const kindId = useId();
  const kindHelpId = useId();
  const { session, sessions } = useConversation();
  const recent = session?.id ?? sessions[0]?.id ?? null;
  /** Undefined until the person picks: the form then follows the open or newest chat. */
  const [picked, setPicked] = useState<string | null | undefined>(undefined);
  const [made, setMade] = useState<Session | null>(null);
  const [kind, setKind] = useState<DocKind>("canvas");
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const chat = picked === undefined ? recent : picked;

  const empty = () => {
    setPicked(undefined);
    setMade(null);
    setKind("canvas");
    setTitle("");
    setProblem(null);
  };

  const create = async () => {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    const name = title.trim() || DOC_WORDS[kind].title;
    try {
      let into = chat;
      if (!into) {
        const made = await api.createSession(name, "personal");
        setMade(made);
        setPicked(made.id);
        into = made.id;
      }
      const doc = await api.createDoc(into, name, kind);
      empty();
      onOpenChange(false);
      markFresh(doc.id);
      navigate(docPath(doc.id, into));
    } catch (err) {
      setProblem(wordsFor(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AdaptiveDialog
      open={open}
      onOpenChange={onOpenChange}
      size="form"
      title="New doc"
      footer={
        <>
          <Button
            type="button"
            variant="secondary"
            disabled={busy}
            onClick={() => {
              empty();
              onOpenChange(false);
            }}
          >
            Cancel
          </Button>
          <Button type="submit" form={formId} loading={busy}>
            {CREATE[kind]}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        aria-label="New doc"
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void create();
        }}
      >
        <TextField label="Title" placeholder={DOC_WORDS[kind].title} maxLength={200} disabled={busy} value={title} onChange={(e) => setTitle(e.target.value)} />
        <Field>
          <FieldLabel id={kindId}>Kind</FieldLabel>
          <FilterChipGroup aria-labelledby={kindId} aria-describedby={kindHelpId} value={kind} onValueChange={(next) => (next === "canvas" || next === "note") && setKind(next)}>
            <FilterChip value="canvas" disabled={busy}>
              Canvas
            </FilterChip>
            <FilterChip value="note" disabled={busy}>
              Note
            </FilterChip>
          </FilterChipGroup>
          <FieldDescription id={kindHelpId}>{KIND_HELP[kind]}</FieldDescription>
        </Field>
        <ChatPicker value={chat} onChange={setPicked} also={made} disabled={busy} helper="A doc belongs to a chat." />
        {problem && <Banner tone="critical" size="compact" body={problem} />}
      </form>
    </AdaptiveDialog>
  );
}
