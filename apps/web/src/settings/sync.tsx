import { useCallback, useEffect, useRef, useState } from "react";
import { AdaptiveDialog, Button, Icon, ListRow, Skeleton, ToggleRow, type IconName } from "@unicron/ui";
import { EditorFollows, type EditorSetups, YourServer } from "@warpcore/contracts/this-computer";
import type { ChoiceChange, ChoiceDevice, ChoicesKept } from "@warpcore/contracts/sync";
import { z } from "zod";
import { apiRequest, wordsFor } from "../chat/api";
import { settingsPath } from "../chat/route";
import { BringSetupRow, readSetups } from "../code/bring-setup";
import { FINISH } from "../code/finish-with";
import { FILE_MOST, followNow, follows, hear, readSetupFile, setFollows, setupFile, takeSetup, thisDevice } from "../follow/follow";
import { counted } from "../shell/format";
import { modKey } from "../shell/keys";
import { navigate } from "../shell/navigation";
import { onThisComputer } from "../shell/projects";
import { RowGroup } from "../shell/row-group";
import { useViewer } from "../shell/status";
import { useToast } from "../shell/toasts";
import { When } from "../shell/when";

/** As contracts' sync has them, which the web app doesn't download. */
const Kept: z.ZodType<ChoicesKept> = z.object({
  here: z.string().nullable().optional(),
  devices: z.array(z.object({ id: z.string(), name: z.string(), kind: z.enum(["computer", "phone", "tablet"]), at: z.string() })),
  changes: z.array(z.object({ id: z.string(), at: z.string(), device: z.string(), changes: z.record(z.string(), z.tuple([z.string().nullable(), z.string().nullable()])) })),
});
const PATH = "/sync/choices";
const CODE_PATH = "/this-computer/editor/follows";
const ICON: Record<ChoiceDevice["kind"], IconName> = { computer: "screen", phone: "mobile", tablet: "mobile" };

const send = (): Record<string, string> => ({ enter: "Return", "mod-enter": modKey() === "Cmd" ? "⌘ Return" : "Ctrl Enter", none: "Button" });
const LABEL: Record<string, { label: string; says: () => Record<string, string> }> = {
  "app/theme": { label: "Theme", says: () => ({ light: "Light", dark: "Dark", system: "System" }) },
  "app/text-size": { label: "Text size", says: () => ({ small: "Small", default: "Default", large: "Large" }) },
  "app/send-with": { label: "Send with", says: send },
  "app/send-with-touch": { label: "Send with, on phones", says: send },
  "app/finish-with": { label: "Finish with", says: () => FINISH },
};

/** What changed in code mode's setup: one thing by its name, more of a kind as how many. */
function codeWords(changes: ChoiceChange["changes"], names: string[], only: boolean): string[] {
  const of = (kind: string) => names.filter((name) => name.startsWith(`code/${kind}`)).map((name) => ({ name: name.slice(`code/${kind}/`.length), was: changes[name]![0], now: changes[name]![1] }));
  const [settings, shortcuts, snippets, extensions] = [of("setting"), of("shortcuts"), of("snippet"), of("extension")];
  const short = (value: string | null) => (value === null ? "default" : value.length > 24 ? null : value.replace(/^"(.*)"$/, "$1"));
  const words: string[] = [];
  const [first] = settings;
  if (first && settings.length > 1) words.push(counted(settings.length, "setting"));
  else if (first) {
    const [was, now] = [short(first.was), short(first.now)];
    words.push(only && was !== null && now !== null ? `${first.name}, ${was} to ${now}` : first.name);
  }
  if (shortcuts.length > 0) words.push("Shortcuts");
  if (snippets.length > 0) words.push(counted(snippets.length, "snippet"));
  for (const [said, some] of [["Added", extensions.filter((it) => it.now !== null)], ["Removed", extensions.filter((it) => it.now === null)]] as const) if (some.length > 0) words.push(`${said} ${some.length === 1 ? some[0]!.name : counted(some.length, "extension")}`);
  return words;
}

/** Each thing a change did, as short as it can be: `Theme, Light to Dark`. */
function changeParts(changes: ChoiceChange["changes"]): string[] {
  const names = Object.keys(changes).filter((name) => !name.startsWith("code/"));
  const code = Object.keys(changes).filter((name) => name.startsWith("code/"));
  const only = names.length === 0 && code.length === 1;
  const words = names.map((name) => {
    const it = LABEL[name];
    const [was, now] = changes[name]!;
    if (!it) return name;
    const say = (value: string | null) => (value === null ? null : (it.says()[value] ?? value));
    if (names.length + code.length > 1) return it.label;
    return [it.label, [say(was), say(now)].filter(Boolean).join(" to ")].join(", ");
  });
  return [...words, ...codeWords(changes, code, only)];
}

/** What one change did, on one line. */
export function changeWords(changes: ChoiceChange["changes"]): string {
  const words = changeParts(changes);
  return words.length > 3 ? `${words.slice(0, 2).join(", ")}, and ${words.length - 2} more` : words.join(", ");
}

/** Every change kept, the latest first. The first is how things are now, so there's nothing to go back to there. */
function EarlierSetups({ changes, onChanged, onClose }: { changes: ChoiceChange[]; onChanged: () => Promise<unknown>; onClose: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const goBack = async (to: string) => {
    setBusy(to);
    setProblem(null);
    try {
      const { choices } = await apiRequest(z.object({ choices: z.record(z.string(), z.string()) }), `${PATH}/back`, { to, device: thisDevice() });
      if (follows()) hear(choices);
      await onChanged();
    } catch (err) {
      setProblem(wordsFor(err));
    } finally {
      setBusy(null);
    }
  };
  return (
    <AdaptiveDialog open size="review" height={changes.length > 6 ? "full" : "content"} title="Earlier setups" onOpenChange={(open) => !open && onClose()} footer={<Button onClick={onClose}>Done</Button>}>
      {problem && (
        <p role="alert" className="type-caption text-critical-text">
          {problem}
        </p>
      )}
      <RowGroup label="Earlier setups">
        {changes.map(({ id, at, device, changes: what }, i) => (
          <ListRow
            key={id}
            role="listitem"
            metaStyle="plain"
            title={changeWords(what)}
            meta={
              <>
                <When at={at} />, on {device}
              </>
            }
            action={
              i > 0 && (
                <Button variant="secondary" size="sm" aria-label={`Go back to ${changeWords(what)}`} loading={busy === id} disabled={busy !== null} onClick={() => void goBack(id)}>
                  Go back
                </Button>
              )
            }
          />
        ))}
      </RowGroup>
    </AdaptiveDialog>
  );
}

/** With no server, a setup goes along in a file. */
function SetupFileRow({ onChanged }: { onChanged: () => Promise<unknown> }) {
  const picker = useRef<HTMLInputElement>(null);
  const [offer, setOffer] = useState<Record<string, [string | null, string]> | null>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const act = async (work: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await work();
    } catch (err) {
      toast(wordsFor(err));
    } finally {
      setBusy(false);
    }
  };
  const save = () =>
    act(async () => {
      const url = URL.createObjectURL(new Blob([await setupFile()], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "warpcore-setup.json";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1_000);
    });
  const read = (file: File | undefined) => {
    if (picker.current) picker.current.value = "";
    if (!file) return;
    void act(async () => {
      const found = file.size > FILE_MOST ? null : await readSetupFile(await file.text());
      if (!found) toast("That file isn't a Warpcore setup.");
      else if (Object.keys(found).length === 0) toast("You already have this setup.");
      else setOffer(found);
    });
  };
  return (
    <>
      <ListRow
        role="listitem"
        leading={<Icon name="document" tone="muted" />}
        title="A file"
        action={
          <span className="flex items-center gap-2">
            <Button variant="secondary" size="sm" disabled={busy} onClick={() => void save()}>
              Save
            </Button>
            <Button variant="secondary" size="sm" disabled={busy} onClick={() => picker.current?.click()}>
              Open
            </Button>
          </span>
        }
      />
      <input ref={picker} type="file" accept=".json,application/json" className="sr-only" tabIndex={-1} aria-label="Setup file" onChange={(event) => read(event.target.files?.[0])} />
      {offer && (
        <AdaptiveDialog
          open
          title="Use this setup?"
          onOpenChange={(open) => !open && setOffer(null)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setOffer(null)}>
                Cancel
              </Button>
              <Button
                loading={busy}
                onClick={() =>
                  void act(async () => {
                    await takeSetup(offer);
                    setOffer(null);
                    await onChanged();
                  })
                }
              >
                Use setup
              </Button>
            </>
          }
        >
          <ul role="list" aria-label="What changes" className="flex flex-col gap-2 type-ui text-text-body">
            {changeParts(offer).map((it) => (
              <li key={it}>{it}</li>
            ))}
          </ul>
        </AdaptiveDialog>
      )}
    </>
  );
}

/** Settings › Sync (canvas "Warpcore: Code mode", Sync, 2026-12-29): what follows the person, where to, and how to go back. */
export function SyncSettings() {
  const here = onThisComputer(useViewer());
  const [on, setOn] = useState(follows);
  const [kept, setKept] = useState<ChoicesKept | null>(null);
  const [failed, setFailed] = useState(false);
  /** Whether there's a server for it to go to. A browser is always on one. */
  const [server, setServer] = useState<boolean | null>(here ? null : true);
  /** The other editors on this computer that have a setup to bring. */
  const [editors, setEditors] = useState<EditorSetups["setups"]>([]);
  /** Null: this computer has no code mode. */
  const [code, setCode] = useState<boolean | null>(null);
  const toast = useToast();
  const [open, setOpen] = useState(false);

  const read = useCallback(
    () =>
      apiRequest(Kept, PATH).then(
        (now) => {
          setKept(now);
          setFailed(false);
        },
        () => setFailed(true),
      ),
    [],
  );
  useEffect(() => {
    // This device's own changes first, so the list has them.
    void (follows() ? followNow() : Promise.resolve()).then(read);
    if (!here) return;
    apiRequest(YourServer, "/this-computer/server").then(
      (it) => setServer(it.state === "on" || it.state === "expired"),
      () => setServer(false),
    );
    apiRequest(EditorFollows, CODE_PATH).then((it) => setCode(it.on), () => undefined);
    readSetups().then((it) => setEditors(it.setups), () => undefined);
  }, [here, read]);

  if (server === null || (!kept && !failed)) return <Skeleton variant="row" />;
  const mine = kept?.here ?? thisDevice().id;
  return (
    <div className="flex flex-col gap-8">
      {server ? (
        <>
          <div>
            <ToggleRow
              label="Warpcore"
              description="Theme, text size, and choices like Finish with"
              checked={on}
              onCheckedChange={(next: boolean) => {
                setOn(next);
                setFollows(next);
              }}
            />
            {code !== null && (
              <ToggleRow
                label="Code mode"
                description="Settings, shortcuts, snippets, and extensions"
                checked={code}
                onCheckedChange={(next: boolean) => {
                  setCode(next);
                  apiRequest(EditorFollows, CODE_PATH, { on: next }, "PUT").catch(() => {
                    setCode(!next);
                    toast("That didn't save. Try again.");
                  });
                }}
              />
            )}
          </div>
          {kept && kept.devices.length > 0 && (
            <RowGroup label="Devices" title="Devices">
              {kept.devices.map((it) => (
                <ListRow key={it.id} role="listitem" metaStyle="plain" leading={<Icon name={ICON[it.kind]} tone="muted" />} title={it.name} meta={it.id === mine ? "This device" : <When at={it.at} />} />
              ))}
            </RowGroup>
          )}
        </>
      ) : (
        <RowGroup label="Same setup on every device" title="Same setup on every device">
          <ListRow
            role="listitem"
            leading={<Icon name="cloud--upload" tone="muted" />}
            title="Your server"
            action={
              <Button size="sm" onClick={() => navigate(settingsPath("profile"))}>
                Connect
              </Button>
            }
          />
          <SetupFileRow onChanged={read} />
        </RowGroup>
      )}
      {((kept && kept.changes.length > 0) || editors.length > 0) && (
        <RowGroup label="Your setup" title="Your setup">
          {kept && kept.changes.length > 0 && (
            <ListRow
              role="listitem"
              leading={<Icon name="recently-viewed" tone="muted" />}
              title="Earlier setups"
              action={
                <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>
                  View
                </Button>
              }
            />
          )}
          {editors.length > 0 && <BringSetupRow found={editors} />}
        </RowGroup>
      )}
      {failed && (
        <p role="alert" className="type-caption text-text-secondary">
          Your devices couldn't be loaded.
        </p>
      )}
      {open && kept && <EarlierSetups changes={kept.changes} onChanged={read} onClose={() => setOpen(false)} />}
    </div>
  );
}
