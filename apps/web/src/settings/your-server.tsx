import { useCallback, useEffect, useState } from "react";
import { Button, ListRow, SectionHeader, TextField } from "@unicron/ui";
import { MeResponse } from "@warpcore/contracts";
import { YourServer, type ServerTrouble } from "@warpcore/contracts/this-computer";
import { apiRequest } from "../chat/api";
import { setProfile } from "../shell/profile";
import { projectsChanged } from "../shell/projects";

const POLL_MS = 1_500;
const TROUBLE: Record<ServerTrouble, string> = {
  address: "Type its web address, like warpcore.example.com.",
  unreachable: "Nothing answered there. Check the address and your connection.",
  "not-warpcore": "Something else answers there. Check the address.",
  "sign-in": "That sign-in didn't finish. Try again.",
};

/**
 * Settings › Profile in the desktop app: the person's own Warpcore server (Sean, 2026-12-22), so their phone and this
 * computer show the same person. Signing in happens in their browser. Without a server nothing here is needed.
 */
export function YourServerSettings() {
  const [server, setServer] = useState<YourServer | null>(null);
  const [address, setAddress] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [lost, setLost] = useState(false);
  const state = server?.state;

  const act = useCallback(async (path: string, body?: unknown, verb?: "DELETE") => {
    setBusy(true);
    setLost(false);
    try {
      setServer(await apiRequest(YourServer, `/this-computer/server${path}`, body, verb));
    } catch {
      setLost(true);
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    let left = false;
    // Without an answer the section keeps what it said.
    const look = () => void apiRequest(YourServer, "/this-computer/server").then((now) => !left && setServer(now), () => {});
    look();
    const timer = state === "waiting" ? setInterval(look, POLL_MS) : undefined;
    return () => {
      left = true;
      clearInterval(timer);
    };
  }, [state]);

  // Signed in or out: the name, photo and address may be others now.
  useEffect(() => {
    if (state === undefined || state === "waiting") return;
    let left = false;
    apiRequest(MeResponse, "/me").then((me) => !left && setProfile(me.profile, me.signedInAs ?? null), () => {});
    projectsChanged();
    return () => void (left = true);
  }, [state]);

  if (!server) return null;
  const host = server.url ? new URL(server.url).host : "";
  const trouble = lost ? "That didn't go through. Try again." : server.failed ? TROUBLE[server.failed] : undefined;

  return (
    <section data-slot="your-server" aria-label="Your server" className="flex flex-col gap-1">
      <SectionHeader title="Your server" level={3} />
      {state === "off" ? (
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void act("/sign-in", { address: address ?? "" });
          }}
        >
          <TextField
            label="Server address"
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
            metaStyle="plain"
            title={state === "waiting" ? "Finish in your browser" : host}
            meta={
              state === "waiting"
                ? `Press Connect if the page shows ${server.code}`
                : (trouble ?? (state === "expired" ? "Your sign-in ran out" : server.reached ? `Signed in as ${server.email}` : "Can't reach it now. Changes wait here."))
            }
            action={
              state === "waiting" ? (
                <div className="flex gap-2">
                  <Button variant="secondary" size="sm" disabled={busy} onClick={() => void act("/sign-in", { address: server.url ?? "" })}>
                    Open again
                  </Button>
                  <Button variant="ghost" size="sm" disabled={busy} onClick={() => void act("/cancel", {})}>
                    Cancel
                  </Button>
                </div>
              ) : (
                <div className="flex gap-2">
                  {state === "expired" ? (
                    <Button variant="secondary" size="sm" disabled={busy} onClick={() => void act("/sign-in", { address: server.url ?? "" })}>
                      Sign in
                    </Button>
                  ) : null}
                  <Button variant="ghost" size="sm" disabled={busy} onClick={() => void act("", undefined, "DELETE")}>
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
