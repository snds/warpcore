import { useEffect, useState } from "react";
import { Button, EmptyState, Icon, ListRow, Skeleton, Switch, useAppFrame } from "@unicron/ui";
import { type Lesson, LessonsResponse, ThisComputer } from "@warpcore/contracts/this-computer";
import { apiRequest } from "../../chat/api";
import { settingsPath } from "../../chat/route";
import { counted } from "../../shell/format";
import { onThisComputer } from "../../shell/projects";
import { RowGroup } from "../../shell/row-group";
import { useViewer } from "../../shell/status";
import { useToast } from "../../shell/toasts";
import { Page } from "../integrations/shared";
import { REACHES } from "../integrations/words";
import { wordsFor } from "./words";

const gigabytes = (bytes: number) => Math.round(bytes / 1e9);
const helped = (n: number) => (n ? ` · helped ${n === 1 ? "once" : `${n} times`}` : "");

/** A lesson as an instruction, and where it came from. */
export const lessonWords = (it: Lesson): { title: string; from: string } =>
  it.about === "names"
    ? { title: it.swap ? `Use “${it.swap.to}”, not “${it.swap.from}”` : "Leave the project's name out", from: `From ${counted(it.chats, "chat")} you renamed${helped(it.helped)}` }
    : { title: `“${REACHES[it.what] ?? it.what}” is fine`, from: `For tools like ${it.from}${helped(it.helped)}` };

/** Settings › Providers › Helper: what it takes, and everything it learned from the person's corrections. */
export function HelperPage() {
  const { phone } = useAppFrame();
  const here = onThisComputer(useViewer());
  const toast = useToast();
  const [helper, setHelper] = useState<ThisComputer["helper"] | null>(null);
  const [lessons, setLessons] = useState<Lesson[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const load = () => {
    setFailed(null);
    apiRequest(LessonsResponse, "/lessons").then((it) => setLessons(it.lessons), (err: unknown) => setFailed(wordsFor(err)));
  };
  useEffect(load, []);
  useEffect(() => {
    if (here) void apiRequest(ThisComputer, "/this-computer").then((it) => setHelper(it.helper), () => undefined);
  }, [here]);

  const forget = (it: Lesson) => {
    setLessons((all) => all?.filter((x) => x.id !== it.id) ?? null);
    apiRequest(LessonsResponse, `/lessons/${it.id}`, undefined, "DELETE").then(
      (now) => setLessons(now.lessons),
      (err: unknown) => {
        toast(wordsFor(err));
        load();
      },
    );
  };
  const turn = (on: boolean) => {
    if (helper) setHelper({ ...helper, state: on ? "waiting" : "off" });
    apiRequest(ThisComputer, "/this-computer/helper", { on }).then(
      (it) => setHelper(it.helper),
      (err: unknown) => {
        toast(wordsFor(err));
        if (helper) setHelper(helper);
      },
    );
  };
  const about = (kind: Lesson["about"], title: string) => {
    const some = lessons?.filter((it) => it.about === kind) ?? [];
    if (!some.length) return null;
    return (
      <RowGroup label={title} title={title}>
        {some.map((it) => {
          const words = lessonWords(it);
          return (
            <ListRow
              key={it.id}
              role="listitem"
              size="compact"
              metaStyle="plain"
              title={words.title}
              meta={words.from}
              action={
                <Button size="sm" variant="secondary" aria-label={`Forget: ${words.title}`} onClick={() => forget(it)}>
                  Forget
                </Button>
              }
            />
          );
        })}
      </RowGroup>
    );
  };
  const shown = helper && helper.state !== "missing" ? helper : null;
  return (
    <Page title="Helper" back={{ href: settingsPath("models"), label: "Providers" }}>
      {!phone && <h1 className="type-title text-text-body">Helper</h1>}
      {shown && (
        <RowGroup label="On this computer" title="On this computer">
          <ListRow
            role="listitem"
            size="compact"
            metaStyle="plain"
            leading={<Icon name="machine-learning-model" tone="muted" />}
            title="Use the helper"
            meta={<span className="whitespace-normal">{shown.state === "off" ? "Your agents name chats instead, and new sources aren't compared." : shown.memory ? `Up to ${gigabytes(shown.memory.takes)} of ${gigabytes(shown.memory.of)} GB of memory while it works` : null}</span>}
            action={<Switch aria-label="Use the helper" checked={shown.state !== "off"} onCheckedChange={turn} />}
          />
        </RowGroup>
      )}
      {failed ? (
        <EmptyState icon="warning--alt" title="Lessons failed to load" body={failed} actionLabel="Try again" onAction={load} />
      ) : lessons === null ? (
        <div role="status" aria-label="Loading lessons">
          <Skeleton variant="row" />
        </div>
      ) : lessons.length === 0 ? (
        <EmptyState icon="machine-learning-model" title="Nothing learned yet" body="Rename a couple of chats, and new ones follow how you name them." />
      ) : (
        <>
          {about("names", "Naming chats")}
          {about("sources", "Checking sources")}
        </>
      )}
    </Page>
  );
}
