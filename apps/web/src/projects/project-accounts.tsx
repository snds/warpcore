import { useState } from "react";
import { Banner, Button, DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger, Icon, IconButton, StatusLabel } from "@unicron/ui";
import type { Project } from "@warpcore/contracts";
import { GITHUB_URL, nameOfAccount, type AccountChoice, type ConnectedAppView } from "@warpcore/contracts/connected-apps";
import { settingsPath } from "../chat/route";
import { CameBack, useAccountSignIn, useReturned, WhoUses } from "../settings/connectors/parts";
import { appPath, choose, pickedIn, useApps, usedIn, type App } from "../settings/connectors/store";
import { wordsFor } from "../settings/models/words";
import { navigate } from "../shell/navigation";
import { useUndoToast } from "../shell/toasts";
import { Fact, Part } from "./about-parts";

/**
 * The apps a project uses, and as whom (accounts canvas, approved 2026-12-28): change it, sign in to one more, or
 * stop using it here, in the midst of work. A new account starts in this project alone, and nothing here signs out.
 */
export function ProjectAccounts({ project }: { project: Pick<Project, "id" | "name" | "partition"> }) {
  const state = useApps();
  const [came, setCame] = useReturned();
  const [tried, setTried] = useState<string | null>(null);
  const signIn = useAccountSignIn((account) => setCame(account.id), { project: project.id });
  // Work projects never use these. Someone who isn't an owner, or a server that can't keep a sign-in, has none.
  if (project.partition === "work" || !state || "failed" in state || !state.available) return null;
  const { apps, choices } = state;
  const start = (app: App, again?: ConnectedAppView) => {
    setTried(app.name);
    void signIn.start(app, again);
  };
  const isUsed = (app: App) => pickedIn(choices, app.url, project.id) !== "none";
  const here = apps.filter(isUsed);
  const rest = apps.filter((app) => !isUsed(app));
  const back = came ? apps.find((app) => app.accounts.some((it) => it.id === came)) : undefined;
  return (
    <Part
      title="Accounts"
      action={
        <DropdownMenu>
          <DropdownMenuTrigger render={<IconButton size="icon-sm" icon="add" label="Add an account" />} />
          <DropdownMenuContent align="end" width="auto">
            {rest.length > 0 && (
              <>
                <DropdownMenuGroup>
                  <DropdownMenuLabel>Already signed in</DropdownMenuLabel>
                  {rest.map((app) => (
                    <DropdownMenuItem key={app.key} onClick={() => void choose(app.url, { in: "project", id: project.id }, "default")}>
                      <Icon name="plug" />
                      {app.name}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuGroup>
                <DropdownMenuSeparator />
              </>
            )}
            {here.length > 0 && (
              <>
                <DropdownMenuGroup>
                  <DropdownMenuLabel>Sign in to</DropdownMenuLabel>
                  {here.map((app) => (
                    <DropdownMenuItem key={app.key} onClick={() => start(app)}>
                      <Icon name="plug" />
                      {`Another ${app.name} account`}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuGroup>
                <DropdownMenuSeparator />
              </>
            )}
            <DropdownMenuItem onClick={() => navigate(settingsPath("connectors"))}>
              <Icon name="search" />
              Find another app
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      }
    >
      {here.length > 0 && (
        <dl>
          {here.map((app) => (
            <Used key={app.key} app={app} project={project} choices={choices} onSignIn={(again) => start(app, again)} />
          ))}
        </dl>
      )}
      {signIn.problem && <Banner tone="critical" size="compact" title={`${tried} didn't connect`} body={signIn.problem} />}
      {signIn.waiting}
      {back && came && <CameBack app={back} id={came} project={project} onClose={() => setCame(null)} onAgain={() => start(back)} />}
    </Part>
  );
}

/** One app here: the account it uses, and the menu to change that. */
function Used({ app, choices, project, onSignIn }: { app: App; choices: readonly AccountChoice[]; project: Pick<Project, "id" | "name">; onSignIn: (again?: ConnectedAppView) => void }) {
  const undoToast = useUndoToast();
  const [problem, setProblem] = useState<string | null>(null);
  const place = { in: "project", id: project.id } as const;
  const pick = (to: string) => {
    setProblem(null);
    return choose(app.url, place, to).catch((err: unknown) => setProblem(wordsFor(err)));
  };
  const using = usedIn(app, choices, project.id);
  const offered = app.accounts.filter((it) => it.onlyProject === null || it.onlyProject === project.id);
  const out = using?.state === "needs_signin";
  const several = app.accounts.length > 1;
  const name = using ? (several || using.account ? nameOfAccount(using, app.accounts) : "Connected") : app.url === GITHUB_URL ? "Each repo's own" : "Pick one";
  const stop = () => {
    const before = pickedIn(choices, app.url, project.id);
    void pick("none").then(() => undoToast({ what: `${app.name} isn't used in ${project.name} now`, undo: () => void pick(before) }));
  };
  return (
    <>
      <Fact label={app.name}>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button variant="ghost" size="sm" aria-label={`${app.name} account, ${out ? `${name}, signed out` : name}`}>
                {out ? <StatusLabel state="needs-you">{name}</StatusLabel> : <span className="truncate">{name}</span>}
                <Icon name="chevron--down" />
              </Button>
            }
          />
          <DropdownMenuContent align="start" width="auto">
            {out && (
              <DropdownMenuItem onClick={() => onSignIn(using)}>
                <Icon name="renew" />
                Reconnect
              </DropdownMenuItem>
            )}
            {several && (
              <>
                <DropdownMenuRadioGroup value={using?.id ?? ""} onValueChange={(id: string) => void pick(id)}>
                  {offered.map((it) => (
                    <DropdownMenuRadioItem key={it.id} value={it.id} closeOnClick>
                      {nameOfAccount(it, app.accounts)} <WhoUses usedBy={it.usedBy} />
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
                <DropdownMenuSeparator />
              </>
            )}
            <DropdownMenuItem onClick={() => onSignIn()}>
              <Icon name="add" />
              Add account
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => navigate(appPath(app))}>
              <Icon name="settings" />
              Open in Settings
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={stop}>
              <Icon name="close" />
              {`Don't use ${app.name} here`}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </Fact>
      {problem && <Banner tone="critical" size="compact" title="That didn't change" body={problem} />}
    </>
  );
}
