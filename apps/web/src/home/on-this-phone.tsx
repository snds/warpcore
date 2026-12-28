import { useEffect, useState } from "react";
import { AdaptiveDialog, Banner, Button, IconTile, ListRow, type IconName } from "@unicron/ui";
import { RowChevron, RowGroup } from "../shell/row-group";
import { install } from "./install-offer";
import { readNotify, turnOnNotify, type NotifyState } from "./notifications";
import { PHONE_KEY } from "./setup-answered";

/** Opened from the Home Screen: no browser bar around it. */
export function installed(): boolean {
  const standalone = (navigator as Navigator & { standalone?: boolean }).standalone;
  return standalone === true || window.matchMedia?.("(display-mode: standalone)").matches === true;
}
const isApple = () => /iPhone|iPad|iPod/.test(navigator.userAgent);

function answered() {
  try {
    localStorage.setItem(PHONE_KEY, "done");
  } catch {
    // Private window: it's offered again next time.
  }
}

/** The taps, drawn, as each phone's browser has them. */
const TAPS: Record<"apple" | "other", { icon: IconName; words: string }[]> = {
  apple: [
    { icon: "upload", words: "Tap Share. It may be under the ••• button." },
    { icon: "add", words: "Tap Add to Home Screen." },
  ],
  other: [
    { icon: "overflow-menu--vertical", words: "Open your browser's menu." },
    { icon: "add", words: "Tap Add to Home screen." },
  ],
};

function InstallSheet({ onClose }: { onClose: () => void }) {
  // Chrome can do it in one tap. Elsewhere only the person can, so the sheet shows how.
  const [offer] = useState(install.offer);
  // Each offer opens once.
  const add = async () => {
    delete install.offer;
    await offer?.prompt().catch(() => undefined);
    onClose();
  };
  return (
    <AdaptiveDialog
      open
      onOpenChange={(next) => !next && onClose()}
      title="Add Warpcore to your Home Screen"
      description="It opens like an app, without the browser bar, and can tell you when something needs you."
      footer={
        offer ? (
          <>
            <Button variant="secondary" onClick={onClose}>
              Not now
            </Button>
            <Button onClick={() => void add()}>Add</Button>
          </>
        ) : (
          <Button onClick={onClose}>Got it</Button>
        )
      }
    >
      {offer ? null : (
        <ol className="flex flex-col gap-3">
          {TAPS[isApple() ? "apple" : "other"].map((tap) => (
            <li key={tap.icon} className="flex items-center gap-3 type-body">
              <IconTile icon={tap.icon} size="m" />
              <span>{tap.words}</span>
            </li>
          ))}
        </ol>
      )}
    </AdaptiveDialog>
  );
}

function NotifySheet({ state, onState, onClose }: { state: NotifyState; onState: (next: NotifyState) => void; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const turnOn = async () => {
    setBusy(true);
    setFailed(false);
    try {
      const next = await turnOnNotify();
      onState(next);
      if (next === "on") onClose();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  const blocked = state === "blocked";
  return (
    <AdaptiveDialog
      open
      onOpenChange={(next) => !next && !busy && onClose()}
      title="Know when something needs you"
      description={blocked ? "Notifications are blocked for Warpcore. Allow them in your phone's settings, then come back." : "Only for questions, failed tasks and work to review. Each project's settings can make it quieter."}
      footer={
        blocked ? (
          <Button onClick={onClose}>Got it</Button>
        ) : (
          <>
            <Button variant="secondary" disabled={busy} onClick={onClose}>
              Not now
            </Button>
            <Button loading={busy} onClick={() => void turnOn()}>
              {failed ? "Try again" : "Turn on"}
            </Button>
          </>
        )
      }
    >
      {failed ? <Banner tone="critical" title="Notifications couldn't be turned on" body="Check your connection and try again." /> : null}
    </AdaptiveDialog>
  );
}

/**
 * The two steps only this phone needs (setup canvas, board P), each a row that opens a sheet. Kept on the device, apart
 * from Get started: a new phone needs them however long the person has used Warpcore. A row goes once it's true.
 */
export function OnThisPhone() {
  const [notify, setNotify] = useState<NotifyState | "reading">("reading");
  const [open, setOpen] = useState<"install" | "notify" | null>(null);
  const [gone, setGone] = useState(false);
  const [added, setAdded] = useState(installed);

  useEffect(() => {
    let live = true;
    const read = () => void readNotify().then((next) => live && setNotify(next), () => live && setNotify(null));
    read();
    // Back from the phone's settings, or from adding it.
    const back = () => {
      if (document.visibilityState === "visible") read();
    };
    const wasAdded = () => setAdded(true);
    document.addEventListener("visibilitychange", back);
    window.addEventListener("appinstalled", wasAdded);
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", back);
      window.removeEventListener("appinstalled", wasAdded);
    };
  }, []);

  // An iPhone only allows notifications once Warpcore is on the Home Screen: that step comes first, and says so.
  const showNotify = notify === "off" || notify === "blocked";
  const done = notify === "on" && added;
  useEffect(() => {
    if (done) answered();
  }, [done]);

  if (gone || notify === "reading" || (added && !showNotify)) return null;
  const hide = () => {
    answered();
    setGone(true);
  };
  const row = (id: "install" | "notify", icon: IconName, title: string, how: string) => (
    <ListRow key={id} role="listitem" metaStyle="plain" title={title} meta={how} leading={<IconTile icon={icon} size="m" />} onClick={() => setOpen(id)} action={<RowChevron />} />
  );
  return (
    <>
      <RowGroup
        label="On this phone"
        title="On this phone"
        action={
          <Button variant="ghost" size="sm" onClick={hide} aria-label="Hide On this phone">
            Hide
          </Button>
        }
      >
        {!added && row("install", "mobile", "Add to Home Screen", "Warpcore opens like an app, with no browser bar.")}
        {showNotify && row("notify", "notification", "Know when something needs you", "A notification, even with Warpcore closed.")}
      </RowGroup>
      {open === "install" && <InstallSheet onClose={() => setOpen(null)} />}
      {open === "notify" && <NotifySheet state={notify} onState={setNotify} onClose={() => setOpen(null)} />}
    </>
  );
}
