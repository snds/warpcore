import { useSyncExternalStore } from "react";

/** How often a device that's lost the server looks for it again. */
const PROBE_MS = 5_000;

type Listener = (online: boolean) => void;

/** The desktop app's own server is on this computer: losing the Wi-Fi doesn't lose it, so only a request that fails says so. */
export const serverIsHere = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window && location.hostname === "127.0.0.1";

/** Whether this device's own word on the network stands in the way of the server. */
export const networkUp = () => typeof navigator === "undefined" || navigator.onLine !== false || serverIsHere();

let online = networkUp();
let probe: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<Listener>();

function set(next: boolean) {
  if (next === online) return;
  online = next;
  if (next) clearTimeout(probe);
  for (const listener of listeners) listener(next);
}

/**
 * Any answer at all means the server's reachable, even a redirect to sign in, which is a different
 * problem with its own notice. Only a request that never arrives counts as offline.
 */
async function look() {
  clearTimeout(probe);
  probe = undefined;
  try {
    await fetch("/api/health", { cache: "no-store", redirect: "manual" });
    set(true);
  } catch {
    set(false);
    probe ??= setTimeout(() => void look(), PROBE_MS);
  }
}

/**
 * A stream broke, which a dropped network and a finished reply look the same as. Asks the server, and
 * says offline only if that doesn't arrive either.
 */
export function check() {
  void look();
}

/** A request or a stream didn't arrive. Looks again until one does. */
export function reportDown() {
  set(false);
  probe ??= setTimeout(() => void look(), PROBE_MS);
}

/** Something arrived from the server. */
export function reportUp() {
  set(true);
}

export const isOnline = () => online;

export function onConnection(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

if (typeof window !== "undefined") {
  window.addEventListener("offline", () => (serverIsHere() ? check() : reportDown()));
  // The device has a network again. Whether it reaches the server is another matter, so look.
  window.addEventListener("online", () => {
    clearTimeout(probe);
    void look();
  });
}

/** Whether the server's reachable right now, as far as this device can tell. */
export function useOnline(): boolean {
  return useSyncExternalStore(
    (change) => onConnection(change),
    isOnline,
    () => true,
  );
}

/** For tests: back to a fresh start. */
export function resetConnection(value = true) {
  clearTimeout(probe);
  probe = undefined;
  online = value;
  listeners.clear();
}
