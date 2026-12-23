import { createContext, useContext, useEffect, useState } from "react";
import { MeResponse } from "@warpcore/contracts";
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
