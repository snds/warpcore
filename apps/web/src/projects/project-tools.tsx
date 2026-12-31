import { lazy, Suspense, useState } from "react";
import { AdaptivePopover, Banner, Button, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger, Icon, IconButton, Skeleton, StatusLabel } from "@unicron/ui";
import type { Project } from "@warpcore/contracts";
import { GITHUB_URL, nameOfAccount, type AccountChoice, type ConnectedAppView } from "@warpcore/contracts/connected-apps";
import { settingsPath } from "../chat/route";
import { TOOL_ICONS } from "../chat/tool-kinds";
import { giveProject, integrationIsHere, setProjectSkills } from "../chat/tool-store";
import { CameBack, useAccountSignIn, useReturned, WhoUses } from "../settings/connectors/parts";
import { appPath, choose, pickedIn, useApps, usedIn, type App } from "../settings/connectors/store";
import { changeIntegration, useIntegrations } from "../settings/integrations/store";
import { wordsFor } from "../settings/models/words";
import { navigate } from "../shell/navigation";
import { useUndoToast } from "../shell/toasts";
import { Line, Part } from "./about-parts";

const ToolList = lazy(() => import("../chat/tool-list").then((m) => ({ default: m.ToolList })));

type Its = Pick<Project, "id" | "name" | "partition" | "skills">;

/**
 * What a project's chats and threads have (add-by-hand canvas, approved 2026-12-30): its apps, and as whom, its
 * integrations, and its skills. All of it changes in the midst of work, and nothing here signs out.
 */
export function ProjectTools({ project }: { project: Its }) {
  const state = useApps();
  const integrations = useIntegrations().data?.integrations ?? [];
  const [came, setCame] = useReturned();
  const [tried, setTried] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const undoToast = useUndoToast();
  const signIn = useAccountSignIn((account) => setCame(account.id), { project: project.id });
  // Work projects never use other apps. Someone who isn't an owner, or a server that can't keep a sign-in, has none.
  const world = project.partition !== "work" && state && "apps" in state && state.available ? state : null;
  const apps = world?.apps ?? [];
  const choices = world?.choices ?? [];
  const start = (app: App, again?: ConnectedAppView) => {
    setTried(app.name);
    void signIn.start(app, again);
  };
  const change = (doing: () => Promise<unknown>) => {
    setProblem(null);
    return doing().catch((err: unknown) => setProblem(wordsFor(err)));
  };
  const used = apps.filter((app) => pickedIn(choices, app.url, project.id) !== "none");
  const its = integrations.filter((it) => it.on && integrationIsHere(it, project.id));
  const skills = project.skills ?? [];
  const back = came ? apps.find((app) => app.accounts.some((it) => it.id === came)) : undefined;
  const takeOut = (name: string, out: () => Promise<unknown>, undo: () => Promise<unknown>) =>
    void change(async () => {
      await out();
      undoToast({ what: `${name} isn't used in ${project.name} now`, undo: () => void change(undo) });
    });
  const remove = (name: string, out: () => Promise<unknown>, undo: () => Promise<unknown>) => <IconButton size="icon-sm" icon="close" label={`Take out ${name}`} onClick={() => takeOut(name, out, undo)} />;
  return (
    <Part
      title="Tools and skills"
      action={
        <AdaptivePopover open={adding} onOpenChange={setAdding} title="Add a tool or skill" align="end" trigger={<IconButton size="icon-sm" icon="add" label="Add a tool or skill" />}>
          <Suspense fallback={<Skeleton variant="row" />}>
            <ToolList
              project={project}
              partition={project.partition}
              adding
              onPick={(tool) => {
                setAdding(false);
                void change(() => giveProject(tool, project, { apps, choices, integrations }));
              }}
              onClose={() => setAdding(false)}
            />
          </Suspense>
        </AdaptivePopover>
      }
    >
      {used.length + its.length + skills.length > 0 && (
        <ul>
          {used.map((app) => (
            <Used key={app.key} app={app} project={project} choices={choices} onSignIn={(again) => start(app, again)} />
          ))}
          {its.map((it) => {
            const { projects } = it;
            // One that's for every project is changed on its own page, or it would be left out of the next project too.
            const out = Array.isArray(projects) ? remove(it.name, () => changeIntegration(it.id, { projects: projects.filter((id) => id !== project.id) }), () => changeIntegration(it.id, { projects })) : undefined;
            return <Line key={it.id} icon={TOOL_ICONS.integration} name={it.name} href={settingsPath("integrations", it.id)} action={out} />;
          })}
          {skills.map((name) => (
            <Line key={name} icon={TOOL_ICONS.skill} name={name} action={remove(name, () => setProjectSkills(project.id, skills.filter((it) => it !== name)), () => setProjectSkills(project.id, skills))} />
          ))}
        </ul>
      )}
      {problem && <Banner tone="critical" size="compact" title="That didn't change" body={problem} />}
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
      <Line
        icon={TOOL_ICONS.app}
        name={app.name}
        action={
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button variant="ghost" size="sm" aria-label={`${app.name} account, ${out ? `${name}, signed out` : name}`}>
                {out ? <StatusLabel state="needs-you">{name}</StatusLabel> : <span className="truncate">{name}</span>}
                <Icon name="chevron--down" />
              </Button>
            }
          />
          <DropdownMenuContent align="end" width="auto">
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
        }
      />
      {problem && (
        <li>
          <Banner tone="critical" size="compact" title="That didn't change" body={problem} />
        </li>
      )}
    </>
  );
}
