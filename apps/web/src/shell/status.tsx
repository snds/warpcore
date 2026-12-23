import { createContext, useContext, useEffect, useState } from "react";
import { MeResponse } from "@warpcore/contracts";
import { api } from "../chat/api";
import { setProfile } from "./profile";

/** Not asked yet, as against "asked, and nobody is signed in" (null). */
const NOT_PROVIDED = Symbol("no viewer provided");
const ViewerContext = createContext<string | null | undefined | typeof NOT_PROVIDED>(NOT_PROVIDED);

/** The shell asks who's signed in once, and hands the answer to everything under it. */
export const ViewerProvider = ViewerContext.Provider as React.Provider<string | null | undefined>;

/**
 * Who's signed in: their address, null when nobody is, undefined until the server has said. Under
 * the shell it's the shell's one answer, so a canvas on any screen names its cursor the same way.
 * Outside it (the shell itself) it asks the server.
 */
export function useViewer() {
  const provided = useContext(ViewerContext);
  const [viewer, setViewer] = useState<string | null | undefined>(undefined);
  const ask = provided === NOT_PROVIDED;
  useEffect(() => {
    if (!ask) return;
    fetch("/api/me")
      .then((r) => (r.ok ? r.json() : null))
      .then((body) => {
        const me = body ? MeResponse.parse(body) : null;
        // The name and photo come with the answer, for everything that shows the person. With neither, the
        // address stands in, as it does before the answer: nothing to tell.
        if (me?.profile?.name || me?.profile?.image || me?.signedInAs) setProfile(me.profile, me.signedInAs);
        setViewer(me ? me.identity.email : null);
      })
      .catch(() => setViewer(null));
  }, [ask]);
  return provided === NOT_PROVIDED ? viewer : provided;
}

/** Returning fires several events at once: visible, focus, pageshow. One look is enough. */
const RETURN_THROTTLE_MS = 2_000;

/**
 * Whether the server has an update on offer, for the mark on the way into Settings. It looks once
 * the app's start is done (`started`: sooner, on a slow phone link, it held up the start's own reads)
 * and again whenever the window comes back into view. Only the server's owners are told about its
 * updates: everyone else gets a 404, which means no offer, as does any failure.
 */
export function useServerUpdateOffer(started: boolean): boolean {
  const [offered, setOffered] = useState(false);
  useEffect(() => {
    if (!started) return;
    let current = true;
    let last = 0;
    const look = () => {
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      if (now - last < RETURN_THROTTLE_MS) return;
      last = now;
      api.updates().then(
        (status) => {
          if (current) setOffered(status.enabled && status.state === "available");
        },
        () => {
          if (current) setOffered(false);
        },
      );
    };
    look();
    document.addEventListener("visibilitychange", look);
    window.addEventListener("pageshow", look);
    window.addEventListener("focus", look);
    return () => {
      current = false;
      document.removeEventListener("visibilitychange", look);
      window.removeEventListener("pageshow", look);
      window.removeEventListener("focus", look);
    };
  }, [started]);
  return offered;
}
