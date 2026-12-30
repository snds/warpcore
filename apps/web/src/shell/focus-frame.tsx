import { useEffect, useState } from "react";
import { AppFrameColumn, AppFrameFocus, AppFrameInset, AppFramePageHead, AppLockup, Button, buttonVariants, EmptyState, PageHead, Skeleton, useViewport } from "@unicron/ui";
import { api, probeServer } from "../chat/api";
import { useAppStatus } from "../chat/conversation-state";
import { settingsPath, type Route } from "../chat/route";
import { MEASURE } from "../layout/measure";
import { navigate } from "./navigation";
import { placeTitle } from "./place-title";

/**
 * The states that close the whole app (Warpcore U-26, cross-app decisions §4): signed out, nothing
 * could load, and the first run with no model. Each is the focus frame (`AppFrameFocus`, 432 wide,
 * the lockup at the top of the column, one primary), the same column at every width. On a short
 * screen the body line goes; the title and the action stay. And the app loading: the shell and the
 * page head with skeleton rows, as States 04 draws it.
 */

/**
 * Installed to a home screen, the app has no browser controls to reload with. Reloading is also the
 * way back from an expired sign-in: Cloudflare Access only answers a whole-page request with its form.
 */
export const reload = () => window.location.reload();

/** On the device once the person chose Not now on the first run. */
export const FIRST_RUN_KEY = "warpcore.firstRun";

function readFirstRunDone(): boolean {
  try {
    return localStorage.getItem(FIRST_RUN_KEY) !== null;
  } catch {
    return false;
  }
}

function saveFirstRunDone() {
  try {
    localStorage.setItem(FIRST_RUN_KEY, "not-now");
  } catch {
    // A private window can refuse storage: the step shows again next time.
  }
}

/** The lockup, centred over the centred empty state under it (visual QA, 2026-11-29: one empty-state look). */
const LOCKUP = (
  <div className="flex justify-center px-4">
    <AppLockup name="Warpcore" />
  </div>
);

function Frame({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <AppFrameFocus lockup={LOCKUP} aria-label={label}>
      {children}
    </AppFrameFocus>
  );
}

/** Signed out at the start: sign in through Cloudflare Access, which a reload brings up. */
export function SignedOut() {
  const { short } = useViewport();
  return (
    <Frame label="Sign in">
      <EmptyState
        icon="login"
        title="Sign in to Warpcore"
        body={short ? undefined : "Your drafts are kept on this device."}
        action={<Button onClick={reload}>Sign in</Button>}
      />
    </Frame>
  );
}

/** A filled-in GitHub issue, which the person reads there and posts, or doesn't. No address, name or chat is in it. */
const reportAddress = () =>
  `https://github.com/snds/warpcore/issues/new?${new URLSearchParams({ title: "Can't reach Warpcore", body: `What were you doing?\n\n\n${navigator.onLine ? "Online" : "Offline"}, ${navigator.userAgent}` })}`;

/** How long the screen waits between looks at the server: soon at first, then less often. */
const PROBE_MS = [3000, 5000, 10000, 15000];

/**
 * Nothing could load: the server didn't answer, or answered with an error. It keeps looking, so a
 * server that restarts (a deploy) brings the app back by itself, and a sign-in that ran out says so
 * and offers Sign in, which an iPhone otherwise never showed (phone QA, 2026-11-28).
 */
export function CantReach() {
  const { short } = useViewport();
  const [signedOut, setSignedOut] = useState(false);
  useEffect(() => {
    let tries = 0;
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    // Only a server that was down and came back reloads the app: one that answers while the app
    // still couldn't load is a different fault, and reloading into it would loop.
    let sawDown = false;
    const look = async () => {
      const state = await probeServer();
      if (stopped) return;
      if (state === "signed-out") return setSignedOut(true);
      if (state === "up") {
        if (sawDown) reload();
        return;
      }
      sawDown = true;
      timer = setTimeout(() => void look(), PROBE_MS[Math.min(tries++, PROBE_MS.length - 1)]);
    };
    void look();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, []);
  if (signedOut) return <SignedOut />;
  return (
    <Frame label="Can't reach Warpcore">
      <EmptyState
        tone="critical"
        title="Can't reach Warpcore"
        body={short ? undefined : "The computer it runs on may be asleep or offline. Trying again on its own."}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={reload}>Try again</Button>
            <a href={reportAddress()} target="_blank" rel="noreferrer" className={buttonVariants({ variant: "ghost" })}>
              Report a problem
            </a>
          </div>
        }
      />
    </Frame>
  );
}

/**
 * The first run's one step, so no folio: no model is connected, the person can connect one, and they
 * haven't chosen Not now on this device. Connect goes to the models; Not now goes into the app.
 */
export function FirstRun({ onDone, later }: { onDone: () => void; later: () => void }) {
  const { short } = useViewport();
  return (
    <Frame label="Welcome">
      <EmptyState
        icon="bot"
        title="Connect a model to start"
        body={short ? undefined : "Use one on your desktop, or one from a provider."}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              onClick={() => {
                onDone();
                navigate(settingsPath("models"));
              }}
            >
              Connect
            </Button>
            <Button
              variant="ghost"
              onClick={later}
            >
              Not now
            </Button>
          </div>
        }
      />
    </Frame>
  );
}

/**
 * Whether the first run's step shows: once the app has loaded with no model, for someone who can
 * connect one (`canEdit` from GET /api/providers, asked only then), who hasn't chosen Not now on this
 * device. Never on a settings address, where Connect leads. Connect or Not now ends it for this visit.
 */
export function useFirstRun(route: Route): { show: boolean; done: () => void; later: () => void } {
  const { status, models, findingModels } = useAppStatus();
  const [ended, setEnded] = useState(readFirstRunDone);
  const [canEdit, setCanEdit] = useState<boolean | null>(null);
  const ask = status === "ready" && models === 0 && !findingModels && !ended;
  useEffect(() => {
    if (!ask || canEdit !== null) return;
    let current = true;
    api.providers().then(
      (r) => current && setCanEdit(r.canEdit),
      // Unknown: the app opens as it would for someone who can't.
      () => current && setCanEdit(false),
    );
    return () => {
      current = false;
    };
  }, [ask, canEdit]);
  const done = () => setEnded(true);
  const later = () => {
    saveFirstRunDone();
    done();
  };
  return { show: ask && canEdit === true && route.kind !== "settings", done, later };
}

/**
 * What a loading frame is titled: the place the address names, as its title row will say it once loaded, so
 * the frame that follows takes its place without a different page showing first (Sean, 2026-11-30: a phone
 * opening Home showed "Chat" first). A chat waits on its title, so it says Chat until it comes.
 */
export function loadingTitle(route: Route): string {
  if (route.kind === "session" || route.kind === "new") return "Chat";
  return placeTitle(route, null).current;
}

/** How many rows the loading frame draws (States 04). */
const ROWS = 5;

/** Five skeleton rows. */
function Rows({ title }: { title: string }) {
  return (
    <AppFrameInset role="status" aria-label={`Loading ${title}`}>
      {Array.from({ length: ROWS }, (_, at) => (
        <Skeleton key={at} variant="row" />
      ))}
    </AppFrameInset>
  );
}

/**
 * The page's head and skeleton rows, while the app loads (States 04), for the chat's own column. The
 * head is a plain `PageHead`: the frame's page head would hand its title to the phone's chrome and
 * take it back the moment the chat arrives, two extra draws of the whole frame at the slowest moment
 * of a phone's start (the browser tests' mid-range phone budget).
 */
export function LoadingRows({ route }: { route: Route }) {
  const title = loadingTitle(route);
  return (
    <div aria-busy="true" className={`flex flex-col gap-4 pt-6 ${MEASURE}`}>
      <AppFrameInset>
        <PageHead title={title} />
      </AppFrameInset>
      <Rows title={title} />
    </div>
  );
}

/**
 * The app loading (States 04, `51:6352`): the shell stands, and the page under it shows its head and
 * skeleton rows until the app has what it needs. The drawn `Syncing · 3 agents` strip is left out:
 * nothing like it is known while loading. Chat draws the same in its own column, so the chat is
 * there, mounted, the moment the app has loaded (chat/conversation.tsx).
 */
export function AppLoading({ route }: { route: Route }) {
  const title = loadingTitle(route);
  return (
    <AppFrameColumn aria-label={title} aria-busy="true">
      <AppFramePageHead title={title} />
      <Rows title={title} />
    </AppFrameColumn>
  );
}
