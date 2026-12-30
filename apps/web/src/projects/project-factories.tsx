import type { Project } from "@warpcore/contracts";
import { FACTORY_LIMITS, FactoriesResponse, FactoryResponse, MAX_FACTORY_STEPS, PERSON_STEP, type Factory, type FactoryStepShown } from "@warpcore/contracts/project-asks";
import { Banner, Button, DropdownMenuItem, EmptyState, Icon, IconButton, Label, ListRow, NativeSelect, NativeSelectOption, Skeleton, TextField } from "@unicron/ui";
import { useEffect, useId, useState } from "react";
import { api, apiRequest } from "../chat/api";
import { useConversation } from "../chat/conversation-state";
import { readDraft, saveDraft } from "../chat/drafts";
import { expertIn, useExperts } from "../chat/expert-icons";
import { useOwnExperts } from "../chat/own-experts";
import { sessionPath } from "../chat/route";
import { navigate } from "../shell/navigation";
import { useUndoToast } from "../shell/toasts";
import { wordsFor } from "../tasks/task-block";

const save = (it: Pick<Factory, "id" | "name" | "steps" | "limitMinutes">) => apiRequest(FactoryResponse, `/factories/${it.id}`, { name: it.name, limitMinutes: it.limitMinutes, steps: it.steps.map(({ id, ...step }) => (id.startsWith(NEW) ? step : { id, ...step })) }, "PUT").then((r) => r.factory);
/** Before the ids of steps that were never saved. */
const NEW = "new-";

/** A project's factories (agent roles canvas, "Its page: the steps, its limits, and what starts it"): run one, change its steps, or remove it. */
export function ProjectFactories({ project }: { project: Project }) {
  const { refreshSessions } = useConversation();
  const [list, setList] = useState<Factory[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const offerUndo = useUndoToast();
  useEffect(() => {
    let live = true;
    apiRequest(FactoriesResponse, `/projects/${project.id}/factories`).then(
      (r) => live && setList(r.factories),
      (err) => live && setProblem(wordsFor(err)),
    );
    return () => {
      live = false;
    };
  }, [project.id]);

  const attempt = async (run: () => Promise<unknown>) => {
    setProblem(null);
    try {
      await run();
    } catch (err) {
      setProblem(wordsFor(err));
    }
  };
  /** To the project's chat, with something begun in its box. */
  const say = (words: string) =>
    attempt(async () => {
      const { chatId } = await api.projectChat(project.id);
      saveDraft(chatId, [readDraft(chatId).trim(), words].filter(Boolean).join("\n\n"));
      void refreshSessions().catch(() => undefined);
      navigate(sessionPath(chatId));
    });
  const remove = (it: Factory) =>
    attempt(async () => {
      await apiRequest(FactoryResponse, `/factories/${it.id}/remove`, {});
      setList((all) => all?.filter((one) => one.id !== it.id) ?? null);
      offerUndo({ what: `Removed ${it.name}`, undo: () => void attempt(async () => (await save(it), setList((all) => [...(all ?? []), it]))) });
    });

  if (list === null) return problem ? <Banner tone="critical" size="compact" body={problem} /> : <Skeleton variant="row" />;
  return (
    <div className="flex flex-col gap-3">
      {problem && <Banner tone="critical" size="compact" body={problem} />}
      {list.length === 0 ? (
        <EmptyState title="No factories yet" />
      ) : (
        <ul role="list" aria-label="This project's factories" className="flex flex-col gap-3">
          {list.map((it) =>
            editing === it.id ? (
              <li key={it.id}>
                <Editor
                  factory={it}
                  onClose={() => setEditing(null)}
                  onSaved={(saved) => {
                    setList((all) => all?.map((one) => (one.id === saved.id ? saved : one)) ?? null);
                    setEditing(null);
                  }}
                />
              </li>
            ) : (
              <ListRow
                key={it.id}
                role="listitem"
                leading={<Icon name="flow" />}
                title={it.name}
                detail={<Flow steps={it.steps} />}
                action={
                  <Button variant="secondary" size="sm" aria-label={`Run it: ${it.name}`} onClick={() => void say(`Use ${it.name} for `)}>
                    Run it
                  </Button>
                }
                menuLabel="More"
                menu={
                  <>
                    <DropdownMenuItem onClick={() => setEditing(it.id)}>
                      <Icon name="edit" />
                      Change the steps
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => void remove(it)}>
                      <Icon name="trash-can" />
                      Remove
                    </DropdownMenuItem>
                  </>
                }
              />
            ),
          )}
        </ul>
      )}
      <div>
        <Button variant="secondary" size="sm" onClick={() => void say("Make a factory for ")}>
          New factory
        </Button>
      </div>
    </div>
  );
}

/** Who does what, in order, on a line. */
function Flow({ steps }: { steps: readonly FactoryStepShown[] }) {
  const own = useOwnExperts(steps.some((it) => it.who !== PERSON_STEP && !expertIn(it.who)));
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
      {steps.map((it, at) => (
        <span key={it.id} className="flex items-center gap-1">
          {at > 0 && <Icon name="arrow--right" size="sm" />}
          <Icon name={it.who === PERSON_STEP ? "user" : (expertIn(it.who, own)?.icon ?? "asterisk")} size="sm" />
          <span>{it.who === PERSON_STEP ? "You" : (expertIn(it.who, own)?.name ?? "General")}</span>
          <span className="sr-only">{`: ${it.title}`}</span>
        </span>
      ))}
    </span>
  );
}

function Editor({ factory, onClose, onSaved }: { factory: Factory; onClose: () => void; onSaved: (it: Factory) => void }) {
  const [name, setName] = useState(factory.name);
  const [steps, setSteps] = useState(factory.steps);
  const limitId = useId();
  const [limit, setLimit] = useState(factory.limitMinutes);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [made, setMade] = useState(0);
  const experts = useExperts();
  const change = (id: string, to: Partial<FactoryStepShown>) => setSteps((all) => all.map((it) => (it.id === id ? { ...it, ...to } : it)));
  const move = (at: number, by: 1 | -1) =>
    setSteps((all) => {
      const next = [...all];
      next.splice(at + by, 0, next.splice(at, 1)[0]!);
      return next;
    });
  const add = () => {
    setMade(made + 1);
    setSteps([...steps, { id: `${NEW}${made}`, who: "general", title: "", words: "" }]);
  };
  const ready = name.trim() !== "" && steps.length > 1 && steps.every((it) => it.title.trim());
  const submit = async () => {
    setBusy(true);
    setProblem(null);
    try {
      onSaved(await save({ id: factory.id, name, limitMinutes: limit, steps: steps.map((it) => (it.who === PERSON_STEP ? { ...it, words: "" } : it)) }));
    } catch (err) {
      setProblem(wordsFor(err));
      setBusy(false);
    }
  };
  return (
    <form
      aria-label={`Change ${factory.name}`}
      className="rule-box flex flex-col gap-4 rounded-lg p-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (ready && !busy) void submit();
      }}
    >
      <TextField label="Name" value={name} maxLength={80} onChange={(event) => setName(event.target.value)} />
      <ol aria-label="Steps" className="flex flex-col gap-4">
        {steps.map((it, at) => {
          const called = `Step ${at + 1}`;
          return (
            <li key={it.id} aria-label={called} className="rule-t flex flex-col gap-3 pt-4">
              <div className="flex items-center gap-1">
                <div className="min-w-0 flex-1">
                  <NativeSelect aria-label={`Who does step ${at + 1}`} value={it.who} onChange={(event) => change(it.id, { who: event.target.value })}>
                    {[...experts, { id: PERSON_STEP, name: "You" }].map((one) => (
                      <NativeSelectOption key={one.id} value={one.id}>
                        {one.name}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                </div>
                <IconButton size="icon-sm" icon="arrow--up" label={`Move step ${at + 1} up`} disabled={at === 0} onClick={() => move(at, -1)} />
                <IconButton size="icon-sm" icon="arrow--down" label={`Move step ${at + 1} down`} disabled={at === steps.length - 1} onClick={() => move(at, 1)} />
                <IconButton size="icon-sm" icon="trash-can" label={`Remove step ${at + 1}`} disabled={steps.length < 3} onClick={() => setSteps(steps.filter((one) => one.id !== it.id))} />
              </div>
              <TextField label={it.who === PERSON_STEP ? "What you decide" : "What it does"} value={it.title} maxLength={80} onChange={(event) => change(it.id, { title: event.target.value })} />
              {it.who !== PERSON_STEP && <TextField multiline maxRows={8} label="Instructions" value={it.words} maxLength={8_000} onChange={(event) => change(it.id, { words: event.target.value })} />}
            </li>
          );
        })}
      </ol>
      <div>
        <Button type="button" variant="ghost" size="sm" disabled={steps.length >= MAX_FACTORY_STEPS} onClick={add}>
          <Icon name="add" />
          Add a step
        </Button>
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor={limitId}>Time limit</Label>
        <NativeSelect id={limitId} value={limit ?? ""} onChange={(event) => setLimit(Number(event.target.value) || null)}>
          <NativeSelectOption value="">No limit</NativeSelectOption>
          {[...new Set([...FACTORY_LIMITS, ...(limit ? [limit] : [])])].map((it) => (
            <NativeSelectOption key={it} value={it}>
              {it < 60 ? `${it} minutes` : it === 60 ? "1 hour" : `${it / 60} hours`}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </div>
      {problem && <Banner tone="critical" size="compact" body={problem} />}
      <div className="flex gap-2">
        <Button type="submit" loading={busy} disabled={!ready} focusableWhenDisabled>
          Save
        </Button>
        <Button type="button" variant="ghost" disabled={busy} onClick={onClose}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
