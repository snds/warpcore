import { useEffect, useState } from "react";
import { Button, EmptyState, Icon, ListRow, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Skeleton } from "@unicron/ui";
import { type SourceChecker, SourceSafety } from "@warpcore/contracts/integrations";
import { type Lesson, LessonsResponse, ThisComputer } from "@warpcore/contracts/this-computer";
import { apiRequest } from "../../chat/api";
import { settingsPath } from "../../chat/route";
import { navigate } from "../../shell/navigation";
import { RowGroup } from "../../shell/row-group";
import { useToast } from "../../shell/toasts";
import { wordsFor } from "../models/words";
import { Page, Tile } from "./shared";
import { forgetLesson, loadIntegrations } from "./store";
import { REACHES } from "./words";

type SourceLesson = Extract<Lesson, { about: "sources" }>;
const WHO: Record<SourceChecker, { name: string; about?: string }> = {
  helper: { name: "On this computer", about: "Free, and nothing leaves it" },
  claude: { name: "Claude", about: "Stronger, and counts toward your usage" },
  nobody: { name: "Nobody" },
};
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });

/** Settings › Integrations › Safety ("Safer sources", approved 2026-12-28): who does the helper's check, and what the person said is fine. */
export function SafetyPage() {
  const toast = useToast();
  const [safety, setSafety] = useState<SourceSafety | null>(null);
  const [fine, setFine] = useState<SourceLesson[]>([]);
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const keep = ({ lessons }: LessonsResponse) => setFine(lessons.filter((it) => it.about === "sources"));
  const load = () => {
    setFailed(null);
    Promise.all([apiRequest(SourceSafety, "/integrations/safety").then(setSafety), apiRequest(LessonsResponse, "/lessons").then(keep)]).catch((err: unknown) => setFailed(wordsFor(err)));
  };
  useEffect(load, []);

  const choose = (by: SourceChecker) => {
    const before = safety!;
    setSafety({ ...before, by });
    apiRequest(SourceSafety, "/integrations/safety", { by }, "PUT").then(
      (now) => {
        setSafety(now);
        void loadIntegrations();
      },
      (err: unknown) => {
        setSafety(before);
        toast(wordsFor(err));
      },
    );
  };
  const turnOn = () => {
    setBusy(true);
    apiRequest(ThisComputer, "/this-computer/helper", { on: true })
      .then(load, (err: unknown) => toast(wordsFor(err)))
      .finally(() => setBusy(false));
  };
  const undo = (it: SourceLesson) => {
    setFine((all) => all.filter((x) => x.id !== it.id));
    forgetLesson(it.id).then(
      (now) => {
        keep(now);
        // What it had put away is an issue again.
        void loadIntegrations();
      },
      (err: unknown) => {
        toast(wordsFor(err));
        load();
      },
    );
  };
  const page = (body: React.ReactNode) => <Page title="Safety">{body}</Page>;
  if (failed) return page(<EmptyState icon="warning--alt" title="Safety settings failed to load" body={failed} actionLabel="Try again" onAction={load} />);
  if (!safety)
    return page(
      <div role="status" aria-label="Loading safety settings">
        <Skeleton variant="row" />
      </div>,
    );
  const choices = (Object.keys(WHO) as SourceChecker[]).filter((it) => it !== "helper" || safety.helper !== "missing");
  const stopped = safety.by === "helper" && safety.helper === "off" ? { title: "The helper is off", label: "Turn on", act: turnOn } : safety.by === "claude" && !safety.claude ? { title: "Claude isn't connected", label: "Connect", act: () => navigate(settingsPath("models")) } : null;
  return page(
    <>
      <RowGroup label="Helper's check" title="Helper's check">
        <ListRow
          role="listitem"
          size="compact"
          metaStyle="plain"
          leading={<Icon name="machine-learning-model" tone="muted" />}
          title="Done by"
          action={
            <Select items={Object.fromEntries(choices.map((it) => [it, WHO[it].name]))} value={safety.by} onValueChange={(next) => next && choose(next as SourceChecker)}>
              <SelectTrigger size="sm" aria-label="Done by">
                <SelectValue />
              </SelectTrigger>
              <SelectContent align="end">
                {choices.map((it) => (
                  <SelectItem key={it} value={it}>
                    <span className="flex flex-col">
                      {WHO[it].name}
                      {WHO[it].about && <span className="type-caption text-text-secondary">{WHO[it].about}</span>}
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          }
        />
        {stopped && (
          <ListRow
            role="listitem"
            size="compact"
            metaStyle="plain"
            leading={<Icon name="warning--alt" className="text-warning-text" />}
            title={stopped.title}
            action={
              <Button size="sm" variant="secondary" loading={busy} onClick={stopped.act}>
                {stopped.label}
              </Button>
            }
          />
        )}
      </RowGroup>
      {fine.length > 0 && (
        <RowGroup label="Your changes to ratings" title="Your changes to ratings">
          {fine.map((it) => {
            const what = `“${REACHES[it.what] ?? it.what}”`;
            return (
              <ListRow
                key={it.id}
                role="listitem"
                size="compact"
                metaStyle="plain"
                leading={<Tile name={it.from} />}
                title={it.from}
                meta={<span className="whitespace-normal">{`You said ${what} is fine, ${day(it.at)}`}</span>}
                action={
                  <Button size="sm" variant="secondary" aria-label={`Undo: ${what} is fine for ${it.from}`} onClick={() => undo(it)}>
                    Undo
                  </Button>
                }
              />
            );
          })}
        </RowGroup>
      )}
    </>,
  );
}
