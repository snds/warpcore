import { useState } from "react";
import { FieldRow, RadioGroup, RadioGroupItem, SectionHeader, SegmentedToggle, SegmentedToggleItem, ToggleRow, useAppFrame } from "@unicron/ui";
import { onTouch, readSendKey, saveSendKey, sendKeys, type SendKey } from "../chat/send-key";
import { modKey } from "../shell/keys";
import { readAutoUpdate, saveAutoUpdate } from "../shell/new-version";
import { isTextSize, useTextSize, type TextSize } from "../text-size";
import type { Theme } from "../theme";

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

/**
 * General (Settings canvas, option A, Sean 2026-12-22): what belongs to no one part of Warpcore. How it looks, how
 * a message is sent, and updating by itself. A pick applies at once and silently (decisions §5: a saved setting
 * says nothing), and is kept on this device. The command menu's Theme group sets the same store.
 */
export function GeneralSettings({ theme, onTheme }: { theme: Theme; onTheme: (theme: Theme) => void }) {
  const { phone } = useAppFrame();
  const [textSize, setTextSize] = useTextSize();
  const [touch] = useState(onTouch);
  const [sendKey, setSendKey] = useState(() => readSendKey(touch));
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
      <div>
        <SectionHeader title={phone ? "This phone" : "This device"} level={3} />
        <ToggleRow
          label="Update automatically"
          description="Loads a new version when you come back, unless you're typing."
          checked={auto}
          onCheckedChange={(on: boolean) => {
            setAuto(on);
            saveAutoUpdate(on);
          }}
        />
      </div>
    </div>
  );
}
