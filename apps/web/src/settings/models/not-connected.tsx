import { useCallback, useEffect, useRef, useState } from "react";
import { Button, IconTile, ListRow, SectionHeader } from "@unicron/ui";
import type { ProviderInfo } from "@warpcore/contracts";
import { ThisComputer } from "@warpcore/contracts/this-computer";
import { api, apiRequest } from "../../chat/api";
import { settingsPath } from "../../chat/route";
import { meta } from "../../shell/format";
import { openSignIn } from "../../shell/open-sign-in";
import { navigate } from "../../shell/navigation";
import { useToast } from "../../shell/toasts";
import { Busy, planRow, PLAN_KEYS, PLANS, Small, type PlanKey } from "./plan-rows";
import { applyProviders, loadProviders } from "./providers-store";
import { ON_SERVER, PLAN_WORDS, rowName, TRAINS, wordsFor } from "./words";

/** While a browser or a download is under way, how often this asks how it's going. */
const POLL_MS = 1_500;
const going = (state: string) => state === "signing-in" || state === "installing";

/** What could answer too: the plans this computer signs in to, then the providers that take a key. */
export function NotConnected({ providers, canEdit }: { providers: ProviderInfo[]; canEdit: boolean }) {
  const toast = useToast();
  const [now, setNow] = useState<ThisComputer | null>(null);
  /** Codex says where its page is, and whoever asked opens it. The others open theirs. */
  const wantsPage = useRef(false);
  const read = useCallback(() => apiRequest(ThisComputer, "/this-computer").then(setNow, () => {}), []);
  useEffect(() => void read(), [read]);

  const busy = now !== null && (going(now.claudeCode.state) || PLAN_KEYS.some((key) => going(now[key].state)));
  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(() => void read(), POLL_MS);
    return () => clearInterval(timer);
  }, [busy, read]);

  // Signed in, by any of them: the list above has one more.
  const ready = now ? [now.claudeCode.state, ...PLAN_KEYS.map((key) => now[key].state)].map((it) => (it === "ready" ? 1 : 0)).join("") : null;
  const last = useRef(ready);
  useEffect(() => {
    if (last.current !== null && ready !== last.current) void loadProviders();
    last.current = ready;
  }, [ready]);

  const page = now?.chatGpt.signInUrl;
  useEffect(() => {
    if (!page || !wantsPage.current) return;
    wantsPage.current = false;
    void openSignIn(page);
  }, [page]);

  const ask = (path: string) => void apiRequest(ThisComputer, `/this-computer/${path}`, {}).then(setNow, (err: unknown) => toast("That didn't start", { description: wordsFor(err) }));
  const signIn = (key: PlanKey) => {
    if (key === "chatGpt") wantsPage.current = true;
    ask(`${PLANS[key].id}/sign-in`);
  };

  const claude = now?.claudeCode;
  const keyed = providers.filter((it) => (!it.connected || it.aliases.length === 0) && it.id !== "claude-code" && !PLAN_KEYS.some((key) => PLANS[key].id === it.id));
  return (
    <div data-not-connected="" className="flex flex-col pt-6">
      <SectionHeader title="Not connected" level={3} />
      <ul role="list" className="row-group">
        {canEdit && claude && claude.state !== "ready" && (
          <ListRow
            render={<li />}
            data-plan="claude-code"
            metaStyle="plain"
            leading={<IconTile icon="terminal" size="m" />}
            title="Claude Code"
            meta={claude.state === "signing-in" ? "Finish in your browser" : claude.failed ? "That didn't finish" : "Your Claude plan pays"}
            action={
              claude.state === "installing" ? (
                <Busy>Installing</Busy>
              ) : claude.state === "signing-in" ? (
                claude.signInUrl ? <Small onClick={() => void openSignIn(claude.signInUrl!)}>Open the page again</Small> : <Busy>Starting</Busy>
              ) : (
                <Small aria-label={`${claude.state === "missing" ? "Install" : "Sign in"}: Claude Code`} onClick={() => ask(claude.state === "missing" ? "claude-code/install" : "claude-code/sign-in")}>
                  {claude.state === "missing" ? "Install" : "Sign in"}
                </Small>
              )
            }
          />
        )}
        {canEdit &&
          now &&
          PLAN_KEYS.filter((key) => now[key].state !== "ready").map((key) => {
            const row = planRow(key, now[key], { signIn: () => signIn(key), openAgain: () => void openSignIn(now[key].signInUrl!) });
            return <ListRow key={key} render={<li />} data-plan={PLANS[key].id} metaStyle="plain" leading={<IconTile icon="chat" size="m" />} title={PLANS[key].title} meta={row.meta} detail={row.detail} action={row.end} />;
          })}
        {keyed.map((it) => (
          <ListRow
            key={it.id}
            render={<li />}
            data-provider={it.id}
            metaStyle="plain"
            leading={<IconTile icon={it.baseUrl ? "laptop" : "cloud"} size="m" />}
            title={it.label}
            meta={meta(PLAN_WORDS[it.plan], it.onServer && ON_SERVER, it.trains && TRAINS)}
            action={
              // It's signed in already, so there's nothing to paste: one press and it answers again.
              it.onServer && canEdit && !it.connected ? (
                <Small aria-label={rowName(it, canEdit)} onClick={() => void api.restoreProviders(it.id).then(applyProviders, (err: unknown) => toast("That didn't connect", { description: wordsFor(err) }))}>
                  Connect
                </Small>
              ) : (
                <Button id={`provider-row-${it.id}`} variant="secondary" size="sm" aria-label={rowName(it, canEdit)} onClick={() => navigate(settingsPath("models", it.id))}>
                  {canEdit && !it.connected ? "Connect" : "Open"}
                </Button>
              )
            }
          />
        ))}
      </ul>
    </div>
  );
}
