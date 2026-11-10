import { useEffect } from "react";

/** Places in Settings that something else in the app can send a person straight to. */
export type SettingsPlace = "spend" | "providers";

const EVENT = "warpcore:open-settings";

/** Opens Settings at `place`, from anywhere, without that part of the app knowing about the shell. */
export function openSettings(place: SettingsPlace) {
  window.dispatchEvent(new CustomEvent<SettingsPlace>(EVENT, { detail: place }));
}

export function useOpenSettingsRequests(onOpen: (place: SettingsPlace) => void) {
  useEffect(() => {
    const listener = (event: Event) => onOpen((event as CustomEvent<SettingsPlace>).detail);
    window.addEventListener(EVENT, listener);
    return () => window.removeEventListener(EVENT, listener);
  }, [onOpen]);
}

let signInOutcome: "connected" | "failed" | null = null;

/**
 * Coming back from a provider's sign-in page: `?settings=providers&signin=connected|failed`. Takes it
 * out of the address, so a reload doesn't repeat it, and says where Settings should open.
 */
export function placeFromAddress(): SettingsPlace | null {
  const params = new URLSearchParams(window.location.search);
  if (params.get("settings") !== "providers") return null;
  const outcome = params.get("signin");
  signInOutcome = outcome === "connected" || outcome === "failed" ? outcome : null;
  params.delete("settings");
  params.delete("signin");
  const rest = params.toString();
  window.history.replaceState(window.history.state, "", `${window.location.pathname}${rest ? `?${rest}` : ""}${window.location.hash}`);
  return "providers";
}

/** Read once, by the providers section. */
export function takeSignInOutcome() {
  const outcome = signInOutcome;
  signInOutcome = null;
  return outcome;
}
