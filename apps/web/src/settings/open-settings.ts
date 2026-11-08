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
