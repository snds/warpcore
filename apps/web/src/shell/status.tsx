import { useEffect, useState } from "react";
import { MeResponse } from "@warpcore/contracts";
import { api } from "../chat/api";

/** Who's signed in: their address, null when nobody is, undefined until the server has said. */
export function useViewer() {
  const [viewer, setViewer] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    fetch("/api/me")
      .then((r) => (r.ok ? r.json() : null))
      .then((body) => setViewer(body ? MeResponse.parse(body).identity.email : null))
      .catch(() => setViewer(null));
  }, []);
  return viewer;
}

/** Returning fires several events at once: visible, focus, pageshow. One look is enough. */
const RETURN_THROTTLE_MS = 2_000;

/**
 * Whether the server has an update on offer, for the mark on the way into Settings. It looks once
 * when the app starts and again whenever the window comes back into view. Only the server's owners
 * are told about its updates: everyone else gets a 404, which means no offer, as does any failure.
 */
export function useServerUpdateOffer(): boolean {
  const [offered, setOffered] = useState(false);
  useEffect(() => {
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
  }, []);
  return offered;
}
