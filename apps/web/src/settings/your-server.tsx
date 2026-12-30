import { useEffect, useState, type ReactNode } from "react";
import { Button, ListRow, SectionHeader, TextField } from "@unicron/ui";
import { MeResponse } from "@warpcore/contracts";
import { YourServer, type ServerTrouble } from "@warpcore/contracts/this-computer";
import { apiRequest } from "../chat/api";
import { setProfile } from "../shell/profile";
import { projectsChanged } from "../shell/projects";

const POLL_MS = 1_500;
/** It tries again by itself every minute, so what this says would soon be old. */
const AGAIN_MS = 10_000;
const TROUBLE: Record<ServerTrouble, string> = {
  address: "Type its web address, like warpcore.example.com.",
  unreachable: "Nothing answered there. Check the address and your connection.",
  "not-warpcore": "Something else answers there. Check the address.",
  "sign-in": "That sign-in didn't finish. Try again.",
};

/** How this computer's server is asked. Setup goes through the desktop app, Settings straight to it. */
export interface ServerHost {
  status(): Promise<YourServer>;
  signIn(address: string): Promise<YourServer>;
  cancel(): Promise<YourServer>;
  signOut(): Promise<YourServer>;
}
const PATH = "/this-computer/server";
const HERE: ServerHost = {
  status: () => apiRequest(YourServer, PATH),
  signIn: (address) => apiRequest(YourServer, `${PATH}/sign-in`, { address }),
  cancel: () => apiRequest(YourServer, `${PATH}/cancel`, {}),
  signOut: () => apiRequest(YourServer, PATH, undefined, "DELETE"),
};

/** Settings › Profile in the desktop app. */
export function YourServerSettings() {
  const [state, setState] = useState<YourServer["state"]>();
  // Signed in or out: the name, photo and address may be others now.
  useEffect(() => {
    if (state === undefined || state === "waiting") return;
    let left = false;
    apiRequest(MeResponse, "/me").then((me) => !left && setProfile(me.profile, me.signedInAs ?? null), () => {});
    projectsChanged();
    return () => void (left = true);
  }, [state]);

  return <YourServerCard host={HERE} onState={setState} />;
}

/**
 * The person's own Warpcore server (Sean, 2026-12-22), so their phone and this computer show the same person, projects
 * and chats. Signing in happens in their browser. Without a server nothing here is needed, so setup asks for no address
 * until it's wanted (`folded`).
 */
export function YourServerCard({ host: ask, folded = false, level = 3, leading, onState }: { host: ServerHost; folded?: boolean; level?: 2 | 3; leading?: ReactNode; onState?: (state: YourServer["state"]) => void }) {
  const [server, setServer] = useState<YourServer | null>(null);
  const [address, setAddress] = useState<string | null>(null);
  const [open, setOpen] = useState(!folded);
  const [busy, setBusy] = useState(false);
  const [lost, setLost] = useState(false);
  const state = server?.state;
  const behind = state === "on" && (!server?.reached || server.synced === false);

  const act = async (asked: Promise<YourServer>) => {
    setBusy(true);
    setLost(false);
    try {
      setServer(await asked);
    } catch {
      setLost(true);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    let left = false;
    // Without an answer the section keeps what it said.
    const look = () => void ask.status().then((now) => !left && setServer(now), () => {});
    look();
    const timer = state === "waiting" || behind ? setInterval(look, behind ? AGAIN_MS : POLL_MS) : undefined;
    return () => {
      left = true;
      clearInterval(timer);
    };
  }, [ask, state, behind]);
  useEffect(() => {
    if (state) onState?.(state);
  }, [state, onState]);

  if (!server) return null;
  const host = server.url ? new URL(server.url).host : "";
  const trouble = lost ? "That didn't go through. Try again." : server.failed ? TROUBLE[server.failed] : undefined;

  return (
    <section data-slot="your-server" aria-label="Your server" className="flex flex-col gap-1">
      <SectionHeader title="Your server" level={level} />
      {state === "off" && !open ? (
        <div role="list" aria-label="Your server" className="row-group">
          <ListRow
            role="listitem"
            metaStyle="plain"
            leading={leading}
            title="Already on your phone?"
            meta="Sign in to your server for the same projects and chats"
            action={
              <Button variant="secondary" size="sm" aria-label="Sign in to your server" onClick={() => setOpen(true)}>
                Sign in
              </Button>
            }
          />
        </div>
      ) : state === "off" ? (
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void act(ask.signIn(address ?? ""));
          }}
        >
          <TextField
            label="Server address"
            autoFocus={folded}
            value={address ?? ""}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="warpcore.example.com"
            helper="Sign in for the same profile, projects and chats as on your phone."
            error={trouble}
            inputMode="url"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            disabled={busy}
          />
          <div>
            <Button type="submit" variant="secondary" loading={busy} disabled={!address?.trim()}>
              Sign in
            </Button>
          </div>
        </form>
      ) : (
        <div role="list" aria-label="Your server" className="row-group">
          <ListRow
            role="listitem"
            data-server-state={state}
            leading={leading}
            metaStyle="plain"
            title={state === "waiting" ? "Finish in your browser" : host}
            meta={
              state === "waiting"
                ? `Press Connect if the page shows ${server.code}`
                : (trouble ?? (state === "expired" ? "Your sign-in ran out" : !server.reached ? "Can't reach it now. Changes wait here." : server.synced === false ? "Projects and chats didn't sync. Trying again soon." : `Signed in as ${server.email}`))
            }
            action={
              state === "waiting" ? (
                <div className="flex gap-2">
                  <Button variant="secondary" size="sm" disabled={busy} onClick={() => void act(ask.signIn(server.url ?? ""))}>
                    Open again
                  </Button>
                  <Button variant="ghost" size="sm" disabled={busy} onClick={() => void act(ask.cancel())}>
                    Cancel
                  </Button>
                </div>
              ) : (
                <div className="flex gap-2">
                  {state === "expired" ? (
                    <Button variant="secondary" size="sm" disabled={busy} onClick={() => void act(ask.signIn(server.url ?? ""))}>
                      Sign in
                    </Button>
                  ) : null}
                  <Button variant="ghost" size="sm" disabled={busy} onClick={() => void act(ask.signOut())}>
                    Sign out
                  </Button>
                </div>
              )
            }
          />
        </div>
      )}
    </section>
  );
}
