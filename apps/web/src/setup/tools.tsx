import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Badge, Banner, Button, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, IconTile, ListRow, Skeleton, Spinner, StatusLabel, Switch, type IconName } from "@unicron/ui";
import type { ToolsHere } from "@warpcore/contracts/this-computer";
import { RowGroup } from "../shell/row-group";
import { YourServerCard, type ServerHost } from "../settings/your-server";
import type { Platform, ToolsHost } from "./host";
import { StepPage } from "./step-page";

const PLACE: Record<Platform, string> = { mac: "this Mac", windows: "this PC", linux: "this computer" };
const POLL_MS = 1_500;
/** Repos asked about here. Any more would make a chore of a step that's meant to need nothing. */
const ASKED = 3;

export function summary({ github }: ToolsHere): string {
  const kinds = new Set(github.accounts.map((it) => it.kind));
  if (kinds.has("personal") && kinds.has("work")) return "Warpcore found your personal and work accounts, and matched your repos to them.";
  return "Warpcore uses what you have. Nothing new to sign in to.";
}

/** The Tools step: what Warpcore found and already uses. It asks only about a repo that fits no account. */
export function Tools({ host, server, platform, onDone, onBack, onFailed }: { host: ToolsHost; server: ServerHost; platform: Platform; onDone: () => void; onBack: () => void; onFailed: (failed: boolean) => void }) {
  const [now, setNow] = useState<ToolsHere | null>(null);
  const [broken, setBroken] = useState(false);
  const place = PLACE[platform];

  /** Every answer is the whole picture, so the newest one is what shows. */
  const show = useCallback(
    async (asked: Promise<ToolsHere>) => {
      try {
        setNow(await asked);
        setBroken(false);
        onFailed(false);
      } catch {
        setBroken(true);
        onFailed(true);
      }
    },
    [onFailed],
  );

  const entered = useRef(false);
  useEffect(() => {
    if (entered.current) return;
    entered.current = true;
    void show(host.look());
  }, [host, show]);

  const waiting = now?.github.state === "waiting";
  useEffect(() => {
    if (!waiting || broken) return;
    const timer = setInterval(() => void show(host.status()), POLL_MS);
    return () => clearInterval(timer);
  }, [waiting, broken, host, show]);

  const next = { label: "Continue", onClick: onDone };
  const failed = broken && <Banner tone="critical" size="compact" title="Warpcore's own server didn't answer." body="You can go on, and Warpcore looks again later." action={<Small onClick={() => void show(host.look())}>Try again</Small>} />;
  if (!now) {
    return (
      <StepPage title={`Your tools on ${place}`} line={broken ? "Warpcore couldn't look for them." : `Looking on ${place}…`} onBack={onBack} next={next}>
        {failed || (
          <>
            <Skeleton variant="row" />
            <Skeleton variant="row" />
          </>
        )}
      </StepPage>
    );
  }

  const { github, synapse } = now;
  const [one, two] = github.accounts;
  const swap =
    github.accounts.length === 2 && one?.kind && two?.kind ? (
      <Button variant="ghost" size="sm" type="button" onClick={() => void show(host.kinds({ [one.login]: two.kind!, [two.login]: one.kind! }))}>
        Swap personal and work
      </Button>
    ) : undefined;
  const more = github.unmatched.length - ASKED;

  return (
    <StepPage title={`Your tools on ${place}`} line={summary(now)} onBack={onBack} next={next}>
      {failed}
      <RowGroup label="GitHub" title="GitHub" action={swap}>
        {github.accounts.map((it) => (
          <Row
            key={it.login}
            icon="git--repo"
            title={it.login}
            marks={it.kind && <Badge>{it.kind === "work" ? "Work" : "Personal"}</Badge>}
            meta={it.repos === 0 ? "Signed in through git" : `${it.repos} repo${it.repos === 1 ? "" : "s"}${it.folder ? `, most in ${it.folder}` : ""}`}
            end={<StatusLabel state="done">Signed in</StatusLabel>}
          />
        ))}
        {github.accounts.length === 0 && <Row icon="git--repo" title="GitHub" {...signIn(github, place, () => void show(host.gitHubSignIn()))} />}
      </RowGroup>
      {github.unmatched.length > 0 && (
        <RowGroup label="Whose is this?" title="Whose is this?">
          {github.unmatched.slice(0, ASKED).map((it) => (
            <Row
              key={it.repo}
              icon="help"
              title={it.repo}
              meta={it.folder}
              end={
                <DropdownMenu>
                  <DropdownMenuTrigger render={<Button variant="secondary" size="sm" type="button" aria-label={`Pick account for ${it.repo}`} />}>Pick account</DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    {github.accounts.map(({ login }) => (
                      <DropdownMenuItem key={login} onClick={() => void show(host.linkRepo(it.repo, login))}>
                        {login}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              }
            />
          ))}
        </RowGroup>
      )}
      {more > 0 && <p className="type-caption text-text-secondary">{`After these, ${more} more ${more === 1 ? "repo needs" : "repos need"} an account. Skip any you don't use.`}</p>}
      <RowGroup label="Apps" title="Apps">
        <Row
          icon="chart--relationship"
          title="Synapse"
          meta={synapse === "missing" ? `Not on ${place}. Warpcore does everything on its own.` : "Shares the workspace, skills and notes with Warpcore"}
          end={synapse === "missing" ? undefined : <Switch aria-label="Use Synapse" checked={synapse === "on"} onCheckedChange={(on) => void show(host.useSynapse(on))} />}
        />
      </RowGroup>
      <YourServerCard host={server} folded level={2} leading={<IconTile icon="bare-metal-server" size="m" />} />
    </StepPage>
  );
}

function signIn({ state, code, canSignIn, failed }: ToolsHere["github"], place: string, go: () => void): { meta: string; end?: ReactNode } {
  const later = "Only needed for repos and pull requests";
  if (state === "waiting")
    return {
      meta: code ? `Type ${code} on the page in your browser` : "Finish in your browser",
      end: (
        <span className="flex items-center gap-2 type-meta text-text-secondary">
          <Spinner label="Waiting" />
          Waiting
        </span>
      ),
    };
  if (state === "no-git") return { meta: `Git isn't on ${place}. ${later}.` };
  if (!canSignIn) return { meta: `Not signed in. ${later}.` };
  return { meta: failed ? "The sign-in didn't finish" : `Not signed in. ${later}.`, end: <Small onClick={go}>{failed ? "Try again" : "Sign in"}</Small> };
}

const Row = ({ icon, title, marks, meta, end }: { icon: IconName; title: string; marks?: ReactNode; meta: string; end?: ReactNode }) => (
  <ListRow role="listitem" metaStyle="plain" leading={<IconTile icon={icon} size="m" />} title={title} marks={marks || undefined} meta={meta} action={end} />
);
const Small = ({ onClick, children }: { onClick: () => void; children: ReactNode }) => (
  <Button variant="secondary" size="sm" type="button" onClick={onClick}>
    {children}
  </Button>
);
