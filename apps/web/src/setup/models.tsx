import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Banner, Button, Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Icon, IconTile, ListRow, Progress, Skeleton, Spinner, StatusLabel, TextField, type IconName } from "@unicron/ui";
import type { ProviderInfo } from "@warpcore/contracts";
import type { ThisComputer } from "@warpcore/contracts/this-computer";
import { RowGroup } from "../shell/row-group";
import { helperComing, helperLine, helperShare } from "../settings/models/helper-words";
import type { ModelsHost, Platform } from "./host";
import { StepPage } from "./step-page";

export const PLACE: Record<Platform, string> = { mac: "this Mac", windows: "this PC", linux: "this computer" };
const STORE: Record<Platform, string> = { mac: "this Mac's Keychain", windows: "Windows Credential Manager", linux: "this computer's key store" };
const APP_NAMES = { ollama: "Ollama", lmstudio: "LM Studio" } as const;
type AppId = keyof typeof APP_NAMES;

/** While something is under way elsewhere (a browser, an installer), how often this page asks how it's going. */
const POLL_MS = 1_500;
/** An app that was asked to start and still doesn't answer by now needs the person. */
const STARTING_MS = 30_000;

/** What went wrong with a key, in a sentence that says what to do. */
const KEY_WORDS: Record<string, string> = {
  key_rejected: "That key isn't valid. Copy it again, or make a new one.",
  provider_unreachable: "They couldn't be reached, so the key wasn't saved. Check your connection and try again.",
  gateway_unavailable: "There's no safe place to keep a key on this computer.",
};
const keyWords = (why: unknown) => KEY_WORDS[String(why)] ?? "That didn't work. Try again.";

const NO_BROWSER = "Your browser didn't open. Try again.";

const list = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

const foundHere = ({ claudeCode, apps }: ThisComputer) => [
  ...(claudeCode.state === "ready" ? ["Claude Code"] : []),
  ...apps.filter((it) => it.state === "ready" && it.models > 0).map((it) => APP_NAMES[it.id]),
];

/** Everything that answers chats now, by name. */
export function answering(now: ThisComputer, cloud: readonly ProviderInfo[]): string[] {
  return [
    ...foundHere(now),
    ...(now.chatGpt.state === "ready" ? ["ChatGPT"] : []),
    ...cloud.filter((it) => it.connected && !["claude-code", "chatgpt", "ollama", "lmstudio"].includes(it.id)).map((it) => it.label),
  ];
}

/** The page's one line: what was found, or that it needs one thing from the person. */
export function summary(now: ThisComputer, place: string): string {
  const { claudeCode, apps } = now;
  if (claudeCode.state === "signing-in") return "Claude Code needs you to sign in. Its page is open in your browser.";
  const ready = foundHere(now);
  if (ready.length > 0) return `${list(ready)} ${ready.length === 1 ? "was" : "were"} found on ${place} and ${ready.length === 1 ? "is" : "are"} added already.`;
  const off = apps.find((it) => it.state === "off");
  if (now.answers) return "You can add more here, or later in Settings.";
  if (off) return `${APP_NAMES[off.id]} is on ${place} but isn't running.`;
  return `Nothing that can answer was found on ${place}. Pick at least one.`;
}

/**
 * The Models step: who answers chats. What's already on this computer is added without asking (Sean, 2026-12-22), and
 * an expired Claude Code sign-in starts again by itself. A key is the last way in, never the first.
 */
export function Models({ host, platform, onDone, onBack, onFailed }: { host: ModelsHost; platform: Platform; onDone: () => void; onBack: () => void; onFailed: (failed: boolean) => void }) {
  const [now, setNow] = useState<ThisComputer | null>(null);
  const [cloud, setCloud] = useState<ProviderInfo[]>([]);
  const [broken, setBroken] = useState(false);
  const [asking, setAsking] = useState<"claude" | "groq" | null>(null);
  const [starting, setStarting] = useState<{ id: AppId; at: number } | null>(null);
  const [stuck, setStuck] = useState<AppId | null>(null);
  const [atOpenRouter, setAtOpenRouter] = useState(false);
  /** Asked for here, and its page not opened yet. */
  const wantsChatGpt = useRef(false);
  const [trouble, setTrouble] = useState<string | null>(null);
  const place = PLACE[platform];

  const read = useCallback(
    async (how: "status" | "look" = "status") => {
      try {
        const [next, providers] = await Promise.all([host[how](), host.providers()]);
        setNow(next);
        setCloud(providers.providers);
        setBroken(false);
        onFailed(false);
        if (providers.providers.some((it) => it.id === "openrouter" && it.connected)) setAtOpenRouter(false);
        return next;
      } catch {
        setBroken(true);
        onFailed(true);
        return null;
      }
    },
    [host, onFailed],
  );

  // Once on the way in. An expired sign-in is started for the person; one they never made, or ended, waits for them.
  const entered = useRef(false);
  useEffect(() => {
    if (entered.current) return;
    entered.current = true;
    void read("look").then(async (found) => {
      if (found?.claudeCode.state === "expired") setNow(await host.signIn().catch(() => found));
    });
  }, [host, read]);

  const page = now?.chatGpt.signInUrl;
  useEffect(() => {
    if (!page || !wantsChatGpt.current) return;
    wantsChatGpt.current = false;
    void host.openChatGpt().catch(() => setTrouble(NO_BROWSER));
  }, [page, host]);

  const gpt = now?.chatGpt.state;
  const waiting = gpt === "signing-in" || gpt === "installing" || now?.claudeCode.state === "signing-in" || now?.claudeCode.state === "installing" || starting !== null || atOpenRouter || (now !== null && helperComing(now.helper));
  useEffect(() => {
    if (!waiting || broken) return;
    const timer = setInterval(() => {
      void read(starting ? "look" : "status").then((next) => {
        if (!starting || !next) return;
        const up = next.apps.some((it) => it.id === starting.id && it.state === "ready");
        if (up || Date.now() - starting.at > STARTING_MS) {
          setStarting(null);
          if (!up) setStuck(starting.id);
        }
      });
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [waiting, broken, starting, read]);

  // Back from an installer or a browser: look again, so what they just did shows.
  useEffect(() => {
    const back = () => void read("look");
    window.addEventListener("focus", back);
    return () => window.removeEventListener("focus", back);
  }, [read]);

  const act = async (work: () => Promise<unknown>, sorry: string) => {
    setTrouble(null);
    try {
      await work();
    } catch {
      setTrouble(sorry);
    }
  };
  const provider = (id: string) => cloud.find((it) => it.id === id);
  const next = { label: "Continue", onClick: onDone, disabled: !now?.answers };

  if (!now) {
    return (
      <StepPage title="Who answers your chats" line={broken ? "Warpcore couldn't look for models." : `Looking on ${place}…`} onBack={onBack} next={next} aside={broken && <Skip onClick={onDone} />}>
        {broken ? (
          <Banner tone="critical" size="compact" title="Warpcore's own server didn't answer." body="Try again, or report a problem." action={<Small onClick={() => void read("look")}>Try again</Small>} />
        ) : (
          <>
            <Skeleton variant="row" />
            <Skeleton variant="row" />
          </>
        )}
      </StepPage>
    );
  }

  const { claudeCode, apps } = now;
  const claude = claudeRow(claudeCode, provider("anthropic")?.connected === true, place, {
    signIn: () => void act(async () => setNow(await host.signIn()), "Claude Code's sign-in didn't start. Try again."),
    openAgain: () => void act(() => host.openSignIn(), NO_BROWSER),
    install: () => void act(async () => setNow(await host.install()), "The install didn't start. Try again."),
    fix: () => setAsking("claude"),
  });
  const chatGpt = chatGptRow(now.chatGpt, {
    signIn: () => {
      wantsChatGpt.current = true;
      void act(async () => setNow(await host.chatGpt()), "The sign-in didn't start. Try again.");
    },
    openAgain: () => void act(() => host.openChatGpt(), NO_BROWSER),
  });
  const shown = apps.filter((it) => it.id === "ollama" || it.state !== "missing");
  const nothing = claudeCode.state === "missing" && apps.every((it) => it.state === "missing");

  return (
    <StepPage title="Who answers your chats" line={summary(now, place)} onBack={onBack} next={next} aside={!now.answers && <Skip onClick={onDone} />}>
      {trouble && <Banner tone="critical" size="compact" title={trouble} />}
      {broken && <Banner tone="critical" size="compact" title="Warpcore's own server stopped answering." action={<Small onClick={() => void read("look")}>Try again</Small>} />}
      <RowGroup label={nothing ? "On this computer" : "Found on this computer"} title={nothing ? "On this computer" : "Found on this computer"}>
        <Row icon="terminal" title="Claude Code" meta={claude.meta} end={claude.end} />
        {shown.map((it) => {
          const name = APP_NAMES[it.id];
          const opening = starting?.id === it.id;
          return (
            <Row
              key={it.id}
              icon="laptop"
              title={name}
              meta={
                it.state === "missing"
                  ? `Not on ${place} yet · free, runs models here`
                  : it.state === "off"
                    ? stuck === it.id
                      ? `It didn't start. Open ${name} yourself, then come back.`
                      : "Installed, not running"
                    : it.models === 0
                      ? "Running, with no models yet"
                      : `On ${place} · ${it.models} model${it.models === 1 ? "" : "s"} · free`
              }
              end={
                it.state === "ready" && it.models > 0 ? (
                  <Added />
                ) : it.state === "ready" ? undefined : it.state === "missing" ? (
                  <Small onClick={() => void act(() => host.getApp(it.id), NO_BROWSER)}>Get {name}</Small>
                ) : opening ? (
                  <Busy>Starting</Busy>
                ) : (
                  <Small
                    onClick={() => {
                      setStuck(null);
                      void act(async () => {
                        await host.startApp(it.id);
                        setStarting({ id: it.id, at: Date.now() });
                      }, `${name} didn't start. Open it yourself, then come back.`);
                    }}
                  >
                    Start {name}
                  </Small>
                )
              }
            />
          );
        })}
      </RowGroup>
      <RowGroup label="Online" title="Online">
        <Row icon="chat" title="ChatGPT" meta={chatGpt.meta} end={chatGpt.end} />
        <Row
          icon="cloud"
          title="Groq"
          meta="Free with limits · sign-up needed"
          end={provider("groq")?.connected ? <Added /> : <Small disabled={!now.canKeepKeys} onClick={() => setAsking("groq")}>Connect</Small>}
        />
        <Row
          icon="cloud"
          title="OpenRouter"
          meta={atOpenRouter ? "Finish in your browser, then come back" : "Some free models, which may train on what you send"}
          end={
            provider("openrouter")?.connected ? (
              <Added />
            ) : (
              <Small
                disabled={!now.canKeepKeys}
                onClick={() =>
                  void act(async () => {
                    await host.openRouter();
                    setAtOpenRouter(true);
                  }, NO_BROWSER)
                }
              >
                {atOpenRouter ? "Open again" : "Sign in"}
              </Small>
            )
          }
        />
      </RowGroup>
      {now.helper.state !== "missing" && (
        <RowGroup label="Built in" title="Built in">
          <HelperRow helper={now.helper} place={place} onRetry={() => void act(async () => setNow(await host.helper()), "The download didn't start. Try again.")} />
        </RowGroup>
      )}
      {!now.canKeepKeys && <Banner tone="warning" size="compact" title="Warpcore can't reach this computer's key store." body="Providers that need a key wait until it can." />}
      <p className="type-caption text-text-secondary">
        {claudeCode.state === "signing-in" ? "This is Claude Code's own sign-in. Warpcore never sees it." : now.answers ? "Change who answers in Settings › Providers." : "You can go on without one. Chats can't answer until you add one."}
      </p>
      {asking && (
        <KeyDialog
          host={host}
          kind={asking}
          store={STORE[platform]}
          canKeepKeys={now.canKeepKeys}
          onSignIn={() => {
            setAsking(null);
            void act(async () => setNow(await host.signIn()), "Claude Code's sign-in didn't start. Try again.");
          }}
          onClose={() => setAsking(null)}
          onConnected={() => {
            setAsking(null);
            void read();
          }}
        />
      )}
    </StepPage>
  );
}

function claudeRow(
  { state, signInUrl, failed }: ThisComputer["claudeCode"],
  byKey: boolean,
  place: string,
  go: { signIn: () => void; openAgain: () => void; install: () => void; fix: () => void },
): { meta: string; end: ReactNode } {
  if (state === "ready") return { meta: `Signed in on ${place} · your Claude plan pays`, end: <Added /> };
  if (byKey) return { meta: "Claude answers with your key · billed by Anthropic", end: <Added /> };
  if (state === "signing-in") return { meta: "Finish in your browser", end: signInUrl ? <Small onClick={go.openAgain}>Open the page again</Small> : <Busy>Waiting</Busy> };
  if (state === "installing") return { meta: "Installing. This takes a minute or two.", end: <Busy>Installing</Busy> };
  if (state === "missing")
    return failed === "install"
      ? { meta: "It couldn't be installed. Check your connection.", end: <Small onClick={go.install}>Try again</Small> }
      : { meta: `Not on ${place} yet · uses your Claude plan`, end: <Small onClick={go.install}>Install</Small> };
  if (state === "off") return { meta: "Turned off in Settings", end: undefined };
  if (failed === "sign-in") return { meta: "The sign-in didn't finish", end: <Small onClick={go.fix}>Fix</Small> };
  return { meta: state === "expired" ? "Its sign-in ended" : `On ${place}, not signed in`, end: <Small onClick={go.signIn}>Sign in</Small> };
}

function chatGptRow({ state, signInUrl, failed, progress }: ThisComputer["chatGpt"], go: { signIn: () => void; openAgain: () => void }): { meta: string; end: ReactNode } {
  if (state === "ready") return { meta: "Signed in · your ChatGPT plan pays", end: <Added /> };
  if (state === "installing") return { meta: "Getting OpenAI's Codex, which signs you in", end: <Busy>{progress ? `${Math.round(progress * 100)}%` : "Starting"}</Busy> };
  if (state === "signing-in") return { meta: "Finish in your browser", end: signInUrl ? <Small onClick={go.openAgain}>Open the page again</Small> : <Busy>Starting</Busy> };
  if (state === "off") return { meta: "Turned off in Settings", end: <Small onClick={go.signIn}>Turn on</Small> };
  if (failed) return { meta: failed === "install" ? "OpenAI's Codex couldn't be downloaded. Check your connection." : "The sign-in didn't finish", end: <Small onClick={go.signIn}>Try again</Small> };
  return { meta: "Your ChatGPT plan pays · opens your browser", end: <Small onClick={go.signIn}>Sign in</Small> };
}

export const HELPER_ICON: IconName = "machine-learning-model";
/** The model Warpcore brings for its own small jobs. It downloads by itself, never holds up a step, and can't be removed. */
export function HelperRow({ helper, place, onRetry, leading = <IconTile icon={HELPER_ICON} size="m" /> }: { helper: ThisComputer["helper"]; place: string; onRetry: () => void; leading?: ReactNode }) {
  const end =
    helper.state === "ready" ? (
      <Added />
    ) : helper.state === "no-space" ? (
      <Small onClick={onRetry}>Try again</Small>
    ) : (
      <span className="block w-24">
        <Progress aria-label="Downloading the helper model" tone={helper.state === "paused" ? "paused" : "default"} value={helperShare(helper)} />
      </span>
    );
  return <ListRow role="listitem" metaStyle="plain" leading={leading} title="Helper model" meta={helperLine(helper, place)} action={end} />;
}

const KEYS = {
  claude: { id: "anthropic", title: "Connect Claude", line: "Your Claude plan through Claude Code is the easy way. A key works too.", label: "Or use a Claude API key", hint: "sk-ant-…", from: "console.anthropic.com", bill: "Billed by Anthropic per use." },
  groq: { id: "groq", title: "Connect Groq", line: "Free with limits. Make a key on their site and paste it here.", label: "Groq API key", hint: "gsk_…", from: "console.groq.com", bill: "Free, with a limit per minute." },
} as const;

/** The last way in: a pasted key. For Claude it opens only after its sign-in failed, and leads with another go at that. */
function KeyDialog({ host, kind, store, canKeepKeys, onSignIn, onClose, onConnected }: { host: ModelsHost; kind: keyof typeof KEYS; store: string; canKeepKeys: boolean; onSignIn: () => void; onClose: () => void; onConnected: () => void }) {
  const it = KEYS[kind];
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [why, setWhy] = useState<string | null>(null);
  const connect = async () => {
    setBusy(true);
    setWhy(null);
    try {
      await host.connect(it.id, key.trim());
      onConnected();
    } catch (err) {
      setWhy(keyWords(err));
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()} closeOnOutsideClick={false}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{it.title}</DialogTitle>
          <DialogDescription>{it.line}</DialogDescription>
        </DialogHeader>
        <DialogBody>
          <form
            id="setup-key"
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              if (key.trim() && !busy) void connect();
            }}
          >
            {kind === "claude" && <Banner tone="critical" size="compact" title="Claude Code couldn't sign you in." body="Its page was closed before it finished." action={<Small onClick={onSignIn}>Try again</Small>} />}
            <TextField
              label={it.label}
              type="password"
              value={key}
              placeholder={it.hint}
              autoComplete="off"
              spellCheck={false}
              disabled={busy || !canKeepKeys}
              error={why ?? undefined}
              helper={`Make one at ${it.from}. ${it.bill} Locked with ${store}.`}
              onChange={(event) => {
                setKey(event.target.value);
                setWhy(null);
              }}
            />
          </form>
        </DialogBody>
        <DialogFooter>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="setup-key" disabled={!key.trim() || busy || !canKeepKeys} aria-busy={busy || undefined}>
            {busy ? "Checking" : "Connect"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const Row = ({ icon, title, meta, end }: { icon: IconName; title: string; meta: string; end: ReactNode }) => (
  <ListRow role="listitem" metaStyle="plain" leading={<IconTile icon={icon} size="m" />} title={title} meta={meta} action={end} />
);
const Small = ({ onClick, disabled, children }: { onClick: () => void; disabled?: boolean; children: ReactNode }) => (
  <Button variant="secondary" size="sm" type="button" onClick={onClick} disabled={disabled}>
    {children}
  </Button>
);
const Skip = ({ onClick }: { onClick: () => void }) => (
  <Button variant="ghost" onClick={onClick}>
    Skip for now
  </Button>
);
const Added = () => <StatusLabel state="done">Added</StatusLabel>;
const Busy = ({ children }: { children: string }) => (
  <span className="flex items-center gap-2 type-meta text-text-secondary">
    <Spinner label={children} />
    {children}
  </span>
);
