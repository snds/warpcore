import { useCallback, useEffect, useState } from "react";
import { FieldRow, NativeSelect, NativeSelectOption, RadioGroup, RadioGroupItem, SectionHeader, SegmentedToggle, SegmentedToggleItem, ToggleRow, useAppFrame } from "@unicron/ui";
import { onTouch, readSendKey, saveSendKey, sendKeys, type SendKey } from "../chat/send-key";
import { FINISH, readFinishWith, saveFinishWith, WAYS } from "../code/finish-with";
import { apiRequest } from "../chat/api";
import { useHeard } from "../follow/heard";
import { modKey } from "../shell/keys";
import { setKeepsOffline, useKeepsOffline, useKept, type Kept } from "../offline/setting";
import { readAutoUpdate, saveAutoUpdate } from "../shell/new-version";
import { onThisComputer } from "../shell/projects";
import { useViewer } from "../shell/status";
import { useToast } from "../shell/toasts";
import { isTextSize, useTextSize, type TextSize } from "../text-size";
import type { Theme } from "../theme";
import { z } from "zod";

/**
 * The three choices, in the words people know (Sean, 2026-12-22; they were the grounds' names, Stone and
 * Graphite). The same words are stored in `warpcore.theme`.
 */
export const THEME_CHOICES: { value: Theme; label: string }[] = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];
const TEXT_SIZES: { value: TextSize; label: string }[] = [
  { value: "small", label: "Small" },
  { value: "default", label: "Default" },
  { value: "large", label: "Large" },
];

const isTheme = (value: unknown): value is Theme => value === "light" || value === "dark" || value === "system";

/** Warpcore in miniature on one ground: the sidebar, two lines and the message box. Its own `light` or `dark`, whatever the page is. */
function Miniature({ ground }: { ground: "light" | "dark" }) {
  return (
    <span className={`${ground} flex min-w-0 flex-1 bg-surface-ground`}>
      <span className="flex w-1/4 flex-col gap-1.5 bg-surface-sunken p-2">
        <span className="h-1 rounded-full bg-text-faint" />
        <span className="h-1 rounded-full bg-text-faint" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-1.5 p-2">
        <span className="h-1 rounded-full bg-text-faint" />
        <span className="h-1 w-2/3 rounded-full bg-text-faint" />
        <span className="mt-auto h-3 rounded-full bg-surface-sunken" />
      </span>
    </span>
  );
}

/** Theme, as pictures of itself, each over its radio. As Unicron's Radio Row cards, the chosen one has an ink edge. */
function ThemeChoice({ theme, onTheme }: { theme: Theme; onTheme: (theme: Theme) => void }) {
  return (
    <RadioGroup aria-label="Theme" value={theme} onValueChange={(next) => isTheme(next) && onTheme(next)}>
      <div className="grid grid-cols-3 gap-3 py-3">
        {THEME_CHOICES.map((choice) => (
          <label key={choice.value} className="flex min-w-0 cursor-pointer flex-col gap-2 type-ui text-text-body">
            <span aria-hidden className={`flex h-20 overflow-hidden rounded-lg border ${choice.value === theme ? "border-text-body" : "border-line-strong"}`}>
              {choice.value !== "dark" && <Miniature ground="light" />}
              {choice.value !== "light" && <Miniature ground="dark" />}
            </span>
            <span className="flex items-center gap-2">
              <RadioGroupItem value={choice.value} aria-label={choice.label} />
              {choice.label}
            </span>
          </label>
        ))}
      </div>
    </RadioGroup>
  );
}

/** As `OpenAtLogin` in contracts' this-computer, which the web app doesn't download. */
const AtLogin = z.object({ on: z.boolean() });

/** Only in the desktop app on its own server, and only once it says how the system has it. */
function OpenAtLoginRow() {
  const toast = useToast();
  const [on, setOn] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    apiRequest(AtLogin, "/this-computer/open-at-login").then(
      (now) => live && setOn(now.on),
      () => {},
    );
    return () => void (live = false);
  }, []);
  if (on === null) return null;
  const change = (next: boolean) => {
    setOn(next);
    apiRequest(AtLogin, "/this-computer/open-at-login", { on: next }, "PUT").then(
      (now) => {
        setOn(now.on);
        if (now.on !== next) toast(`Your computer didn't let Warpcore turn that ${next ? "on" : "off"}.`);
      },
      () => {
        setOn(!next);
        toast("That didn't save. Try again.");
      },
    );
  };
  return <ToggleRow label="Open at login" description="Warpcore starts when you log in to this computer." checked={on} onCheckedChange={change} />;
}

/** As `UpkeepNetwork` in contracts' this-computer. */
const UpkeepUses = z.object({ github: z.boolean(), trackers: z.boolean() });
type UpkeepUses = z.infer<typeof UpkeepUses>;
const UPKEEP_USES: { key: keyof UpkeepUses; label: string }[] = [
  { key: "github", label: "GitHub" },
  { key: "trackers", label: "Issue trackers" },
];

/** What the workspace's nightly upkeep may reach. Only where it's set up on this computer; Synapse shows the same switches. */
function UpkeepRows() {
  const toast = useToast();
  const [uses, setUses] = useState<UpkeepUses | null>(null);
  useEffect(() => {
    let live = true;
    apiRequest(UpkeepUses, "/this-computer/upkeep").then(
      (now) => live && setUses(now),
      () => {},
    );
    return () => void (live = false);
  }, []);
  if (!uses) return null;
  const change = (key: keyof UpkeepUses, on: boolean) => {
    setUses({ ...uses, [key]: on });
    apiRequest(UpkeepUses, "/this-computer/upkeep", { [key]: on }, "PUT").then(setUses, () => {
      setUses((now) => now && { ...now, [key]: !on });
      toast("That didn't save. Try again.");
    });
  };
  return (
    <div>
      <SectionHeader title="Nightly upkeep may use" level={3} />
      {UPKEEP_USES.map(({ key, label }) => (
        <ToggleRow key={key} label={label} checked={uses[key]} onCheckedChange={(on: boolean) => change(key, on)} />
      ))}
    </div>
  );
}

const size = (bytes: number) => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.ceil(bytes / 1e6)} MB`);

/** What it keeps, then how far it's got. */
function keptWords(on: boolean, kept: Kept): string {
  if (!on || kept.state === "idle") return "Chats and notes";
  if (kept.state === "saving") return `Saving chat ${Math.min(kept.done + 1, kept.total)} of ${kept.total}`;
  if (kept.state === "full") return "This device is out of space. Some chats and notes aren't saved.";
  return kept.bytes === null ? "Chats and notes saved" : `Chats and notes saved, ${size(kept.bytes)}`;
}

/** Not in the desktop app on its own server: everything is on that computer already. */
function KeepOfflineRow() {
  const on = useKeepsOffline();
  const kept = useKept();
  return <ToggleRow label="Keep offline" description={keptWords(on, kept)} checked={on} onCheckedChange={setKeepsOffline} />;
}

/**
 * General (Settings canvas, option A, Sean 2026-12-22): what belongs to no one part of Warpcore. How it looks, how
 * a message is sent, and updating by itself. A pick applies at once and silently (decisions §5: a saved setting
 * says nothing), and is kept on this device. The command menu's Theme group sets the same store.
 */
export function GeneralSettings({ theme, onTheme }: { theme: Theme; onTheme: (theme: Theme) => void }) {
  const { phone } = useAppFrame();
  const here = onThisComputer(useViewer());
  const [textSize, setTextSize] = useTextSize();
  const [touch] = useState(onTouch);
  const [sendKey, setSendKey] = useState(() => readSendKey(touch));
  const [finish, setFinish] = useState(() => readFinishWith() ?? "pull_request");
  useHeard(
    useCallback(() => {
      setSendKey(readSendKey(touch));
      setFinish(readFinishWith() ?? "pull_request");
    }, [touch]),
  );
  const [auto, setAuto] = useState(readAutoUpdate);
  const mac = modKey() === "Cmd";
  const enter = mac || touch ? "Return" : "Enter";
  const sendLabel: Record<SendKey, string> = { enter, "mod-enter": mac ? `⌘ ${enter}` : `Ctrl ${enter}`, none: "Button" };

  return (
    <div className="flex flex-col gap-8">
      <div>
        <SectionHeader title="Appearance" level={3} />
        <ThemeChoice theme={theme} onTheme={onTheme} />
        <FieldRow label="Text size">
          <SegmentedToggle aria-label="Text size" value={textSize} onValueChange={(next) => isTextSize(next) && setTextSize(next)}>
            {TEXT_SIZES.map((size) => (
              <SegmentedToggleItem key={size.value} value={size.value}>
                {size.label}
              </SegmentedToggleItem>
            ))}
          </SegmentedToggle>
        </FieldRow>
      </div>
      <div>
        <SectionHeader title="Chats" level={3} />
        <FieldRow label="Send with">
          <SegmentedToggle
            aria-label="Send with"
            value={sendKey}
            onValueChange={(next) => {
              const key = sendKeys(touch).find((known) => known === next);
              if (!key) return;
              setSendKey(key);
              saveSendKey(key);
            }}
          >
            {sendKeys(touch).map((key) => (
              <SegmentedToggleItem key={key} value={key} aria-label={key === "mod-enter" ? `${mac ? "Command" : "Control"} ${enter}` : undefined}>
                {sendLabel[key]}
              </SegmentedToggleItem>
            ))}
          </SegmentedToggle>
        </FieldRow>
      </div>
      {here && (
        <div>
          <SectionHeader title="Code" level={3} />
          <FieldRow label="Finish with">
            <NativeSelect
              aria-label="Finish with"
              value={finish}
              onChange={(event) => {
                const how = WAYS.find((it) => it === event.target.value);
                if (!how) return;
                setFinish(how);
                saveFinishWith(how);
              }}
            >
              {WAYS.map((how) => (
                <NativeSelectOption key={how} value={how}>
                  {FINISH[how]}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </FieldRow>
        </div>
      )}
      <div>
        <SectionHeader title={phone ? "This phone" : "This device"} level={3} />
        {!here && <KeepOfflineRow />}
        <ToggleRow
          label="Update automatically"
          description="Loads a new version when you come back, unless you're typing."
          checked={auto}
          onCheckedChange={(on: boolean) => {
            setAuto(on);
            saveAutoUpdate(on);
          }}
        />
        {here && <OpenAtLoginRow />}
      </div>
      {here && <UpkeepRows />}
    </div>
  );
}
